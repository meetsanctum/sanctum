//! What the core asks of apps that run: starting one, changing what it may
//! reach, stopping it, removing it, and how it stands. It asks as it asks a
//! manager that runs apps in containers.
//!
//! Whether an app that ended starts again is the core's to say, never this
//! program's. Nothing is reserved for an app before it starts either: a box
//! takes memory as its app needs it, and its data grows in the free space of
//! the disk, so there is no room to count and hold.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::apps::{self, AppId};
use crate::groups::{App, Cause, Ended, Priority};
use crate::packages::{Package, Packages};
use crate::reach::{IsHome, Policy, Reach};
use crate::run::Handle;
use crate::running::{Refused, Run, State};
use crate::say;
use crate::server::Response;

/// The memory an app may ask for, in MB, as the box program takes it.
const MEMORY_MB: std::ops::RangeInclusive<u32> = 1..=1024;
/// The data it may keep, in MB, and what it may where the core doesn't say.
const DATA_MB: std::ops::RangeInclusive<u32> = 32..=1_048_576;
const USUAL_DATA_MB: u32 = 256;

/// How long an app has to stop by itself, and how much longer until its box
/// has ended.
const STOP: Duration = Duration::from_secs(10);
const ENDED: Duration = Duration::from_secs(5);
/// How long a start waits for a program that crashed to be back.
const PROGRAM: Duration = Duration::from_secs(10);
const LOOK_AGAIN: Duration = Duration::from_millis(100);
/// How long a program may take to say that a reach holds.
const REACHES: Duration = Duration::from_secs(10);
/// How long a request waits for another one about the same app.
const TURN: Duration = Duration::from_secs(20);

/// Answers what is asked of running apps.
pub struct Starts {
    pub handle: Handle,
    pub packages: Packages,
    /// Where each app's data is, and where the core listens for each.
    pub data: PathBuf,
    pub sockets: PathBuf,
    /// Names this run of the manager.
    pub manager: String,
    pub is_home: IsHome,
    pub turns: Turns,
    /// The apps whose addresses outside the home were spoken of: anyone on the
    /// home's network can make more of them.
    pub told: Mutex<BTreeSet<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Start {
    folder: String,
    memory_mb: u32,
    data_mb: Option<u32>,
    #[serde(default)]
    priority: Priority,
    #[serde(default)]
    keep: bool,
    lan: Option<Policy>,
}

#[derive(Deserialize)]
struct Change {
    #[serde(flatten)]
    policy: Policy,
    manager: String,
    holder: String,
}

impl Starts {
    /// The packages the core can start, as it asks for them.
    pub fn staged(&self) -> Value {
        let staged = |(id, package): (&String, &Package)| {
            let about = json!({ "version": package.version, "folder": package.folder });
            (id.clone(), about)
        };
        json!({ "apps": self.packages.iter().map(staged).collect::<serde_json::Map<_, _>>() })
    }

    /// Every app that runs or ran, and how it stands.
    pub fn list(&self) -> Value {
        let about = |id: &String| {
            let mut state = shown(&self.handle.state(id));
            state["app"] = json!(id);
            state
        };
        let known = self.packages.keys().map(about);
        json!({
            "containers": known.filter(|about| about["state"] != "none").collect::<Vec<_>>(),
        })
    }

    /// How one app stands.
    pub fn state(&self, app: &AppId) -> Value {
        shown(&self.handle.state(app.as_str()))
    }

    /// Starts an app, and answers once what it may reach holds.
    pub fn start(&self, app: &AppId, body: &[u8]) -> Response {
        let Some(asked) = read::<Start>(body)
            .filter(|asked| asked.lan.as_ref().is_none_or(Policy::is_valid))
            .filter(|asked| asked.data_mb.is_none_or(|size| DATA_MB.contains(&size)))
        else {
            return Response::error(400, "Invalid start request");
        };
        if !MEMORY_MB.contains(&asked.memory_mb) {
            let most = MEMORY_MB.end();
            return Response::error(400, &format!("An app may have 1 to {most} MB of memory"));
        }
        let id = app.as_str();
        let package = self
            .packages
            .get(id)
            .filter(|package| package.folder == asked.folder);
        let Some(package) = package else {
            return Response::error(404, "That build of the app isn't here");
        };
        let Some(_turn) = self.turns.take(id) else {
            return busy();
        };
        let data_mb = asked.data_mb.unwrap_or(USUAL_DATA_MB);
        let new = || App {
            id: id.into(),
            package: package.path.clone(),
            core: self.sockets.join(id).join("core.sock"),
            memory_mb: asked.memory_mb,
            data: apps::database(&self.data, app),
            data_mb,
            reach: asked.lan.as_ref().map(|policy| self.reach_of(id, policy)),
        };
        // While it runs, its box sees to that.
        let runs = matches!(self.handle.state(id), State::Running);
        if !runs && apps::bytes_in(&self.data.join(id)).unwrap_or(0) > most_data(data_mb) {
            let why = format!("The app's data is larger than {data_mb} MB can become");
            return Response::error(409, &why);
        }
        let policy = asked.lan.as_ref();
        let until = Instant::now() + PROGRAM;
        loop {
            let named = policy.map(Policy::name);
            let start = (asked.priority, new(), named);
            match self.handle.start(start, asked.keep, REACHES) {
                Ok(run) => return Response::ok(self.started(&run, policy)),
                // The core wants it afresh, or it is another build of it.
                Err(Refused::Runs) => {
                    if !self.end(id) {
                        return Response::error(503, "The app didn't stop");
                    }
                }
                Err(Refused::ProgramDown) if Instant::now() < until => thread::sleep(LOOK_AGAIN),
                Err(Refused::Late) => {
                    // Nobody knows what it may reach.
                    self.end(id);
                    return Response::error(503, "The app's program didn't answer");
                }
                Err(_) => return Response::error(503, "The app's program isn't running"),
            }
        }
    }

    fn started(&self, run: &Run, policy: Option<&Policy>) -> Value {
        let mut answer = json!({ "kept": run.is_kept });
        if let Some(policy) = policy {
            answer["lan"] = self.version(policy, run.number);
        }
        answer
    }

    /// Which policy holds, for which run of which program.
    fn version(&self, policy: &Policy, run: u64) -> Value {
        json!({
            "core": policy.core,
            "count": policy.count,
            "manager": self.manager,
            "holder": holder(run),
        })
    }

    fn reach_of(&self, id: &str, policy: &Policy) -> Reach {
        let (reach, left_out) = policy.reach(self.is_home);
        if left_out > 0 && lock(&self.told).insert(id.into()) {
            say!("{id} may not reach {left_out} addresses that aren't a home's");
        }
        reach
    }

    /// Changes what a running app may reach. Once this has answered, nothing it
    /// took away is open.
    pub fn reach(&self, app: &AppId, body: &[u8]) -> Response {
        let Some(change) = read::<Change>(body).filter(|change| change.policy.is_valid()) else {
            return Response::error(400, "Invalid network policy");
        };
        let id = app.as_str();
        // A run of the app is one of this manager's: another's has gone with it.
        let run = (change.manager == self.manager)
            .then(|| change.holder.strip_prefix("run-")?.parse().ok())
            .flatten();
        let Some(run) = run else {
            return Response::error(409, "That run of the app is over");
        };
        let policy = &change.policy;
        let reach = self.reach_of(id, policy);
        match self.handle.reach(id, run, policy.name(), reach, REACHES) {
            Ok(_) => Response::ok(self.version(policy, run)),
            Err(Refused::Stale) => Response::error(409, "A newer policy holds"),
            Err(Refused::Late) => Response::error(503, "The app's program didn't answer"),
            Err(_) => Response::error(409, "That run of the app is over"),
        }
    }

    /// Stops an app, which may have stopped already.
    pub fn stop(&self, app: &AppId, body: &[u8]) -> Response {
        #[derive(Deserialize)]
        struct Asked {
            // Nothing is kept for one that is on, so it gives nothing back.
            #[serde(rename = "off")]
            _off: Option<bool>,
        }
        if !body.is_empty() && read::<Asked>(body).is_none() {
            return Response::error(400, "Invalid stop request");
        }
        self.stopped(app, |_| ())
    }

    /// Stops an app and forgets how it ended. Its data stays.
    pub fn remove(&self, app: &AppId) -> Response {
        self.stopped(app, |id| self.handle.forget(id))
    }

    fn stopped(&self, app: &AppId, then: impl FnOnce(&str)) -> Response {
        let Some(_turn) = self.turns.take(app.as_str()) else {
            return busy();
        };
        if !self.end(app.as_str()) {
            return Response::error(503, "The app didn't stop");
        }
        then(app.as_str());
        Response::empty()
    }

    /// Whether the app no longer runs, once it had its time to stop.
    fn end(&self, id: &str) -> bool {
        self.handle.stop_app(id, STOP, STOP + ENDED) || {
            // A program ends its apps on time unless it is stuck itself.
            self.handle.end_program_of(id);
            self.handle.stop_app(id, STOP, ENDED)
        }
    }
}

/// The name of an app's run for the core.
fn holder(run: u64) -> String {
    format!("run-{run}")
}

fn busy() -> Response {
    Response::error(503, "Another request about the app isn't done")
}

fn read<T: DeserializeOwned>(body: &[u8]) -> Option<T> {
    serde_json::from_slice(body).ok()
}

/// The most an honest app's files hold, in bytes: its database, a log of as
/// much again with 24 bytes on each page of 4,096, and the 8 MB of the log that
/// wait there from before.
fn most_data(data_mb: u32) -> u64 {
    let data = u64::from(data_mb) * 1024 * 1024;
    2 * data + data / 4096 * 24 + 8 * 1024 * 1024
}

/// How an app stands, as the core reads it.
fn shown(state: &State) -> Value {
    match state {
        State::Running => json!({ "state": "running" }),
        State::Unknown => json!({ "state": "none" }),
        State::Ended(Ended { code, cause }) => {
            let mut shown = json!({ "state": "stopped" });
            if let Some(code) = code {
                shown["exitCode"] = json!(code);
            }
            match cause {
                Cause::App => {}
                Cause::Memory => shown["outOfMemory"] = json!(true),
                Cause::Program => shown["blameless"] = json!(true),
            }
            shown
        }
    }
}

/// Lets one request at a time start, stop or clear away an app.
#[derive(Default)]
pub struct Turns {
    taken: Mutex<BTreeSet<String>>,
    freed: Condvar,
}

/// The turn one request has. Dropping it gives it to the next.
pub struct Turn<'a>(&'a Turns, String);

impl Turns {
    /// Waits for the turn, but not for ever.
    pub fn take(&self, id: &str) -> Option<Turn<'_>> {
        self.within(id, TURN)
    }

    fn within(&self, id: &str, limit: Duration) -> Option<Turn<'_>> {
        let (mut taken, waited) = self
            .freed
            .wait_timeout_while(lock(&self.taken), limit, |taken| taken.contains(id))
            .unwrap_or_else(PoisonError::into_inner);
        if waited.timed_out() {
            return None;
        }
        taken.insert(id.into());
        Some(Turn(self, id.into()))
    }
}

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        lock(&self.0.taken).remove(&self.1);
        self.0.freed.notify_all();
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
impl Starts {
    /// Of a manager that has gone.
    pub fn of_nobody(folder: &std::path::Path, audit: std::sync::Arc<crate::audit::Audit>) -> Self {
        Self {
            handle: Handle::to_nobody(audit),
            packages: Packages::new(),
            data: folder.join("apps"),
            sockets: folder.join("s"),
            manager: "manager".into(),
            is_home: crate::reach::is_home,
            turns: Turns::default(),
            told: Mutex::default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requests_about_one_app_take_turns_and_those_about_others_do_not_wait() {
        let turns = Turns::default();
        let short = Duration::from_millis(20);
        let first = turns.within("sanctum.example", short).unwrap();
        assert!(turns.within("sanctum.example", short).is_none());
        assert!(turns.within("sanctum.other", short).is_some());

        thread::scope(|scope| {
            let next = scope.spawn(|| turns.within("sanctum.example", TURN).is_some());
            drop(first);
            assert!(next.join().unwrap());
        });
        assert!(turns.within("sanctum.example", short).is_some());
    }

    #[test]
    fn how_an_app_ended_is_told_as_the_core_reads_it() {
        let ended = |code, cause| shown(&State::Ended(Ended { code, cause }));
        assert_eq!(shown(&State::Running), json!({ "state": "running" }));
        assert_eq!(shown(&State::Unknown), json!({ "state": "none" }));
        assert_eq!(
            ended(Some(3), Cause::App),
            json!({ "state": "stopped", "exitCode": 3 })
        );
        assert_eq!(
            ended(Some(1), Cause::Memory),
            json!({ "state": "stopped", "exitCode": 1, "outOfMemory": true })
        );
        assert_eq!(
            ended(None, Cause::Program),
            json!({ "state": "stopped", "blameless": true })
        );
    }

    #[test]
    fn an_apps_data_may_be_twice_its_limit_and_a_little_more() {
        let mb = 1024 * 1024;
        assert!(most_data(256) > (2 * 256 + 8) * mb);
        assert!(most_data(256) < (2 * 256 + 10) * mb);
    }
}
