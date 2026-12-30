//! The home's network for the core: what is found on it of the services apps
//! look for, and the home announced there, through `sanctum-home-network`.
//! The network may not be there to have, as while another program holds
//! mDNS's port: then it is tried until it is, and nothing is found meanwhile.

#[cfg(test)]
mod tests;

use std::io;
use std::panic::{self, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread::JoinHandle;
use std::time::Duration;

use sanctum_home_network::{Announcement, HomeNetwork, Log, Options, SERVICE, is_service_type};
use serde_json::{Value, json};

use crate::run::Settings;
use crate::server::Response;
use crate::threads::vital;
use crate::{say, state};

/// The core's port where `sanctum run` is told no other.
const CORE_PORT: u16 = 4100;
/// How many questions about what is found are taken at once. The core asks one
/// at a time and each may wait, so more are those of cores that are gone,
/// which must not keep the server's connections from the rest.
const ASKING: usize = 4;
/// How long a question waits for news, as the network's own answers do.
const WAIT: Duration = Duration::from_secs(30);
/// Where the next question starts while there is no network to ask.
const NOT_YET: &str = "not-yet";

/// What the manager does on the home's network.
#[derive(Clone, Debug)]
pub struct Network {
    /// The service type the home is announced as; none announces nothing.
    pub announce: Option<String>,
    /// mDNS's port, or for a test another, which no device listens on.
    pub port: u16,
}

/// What is asked of the home's network once it is there.
pub trait Looking: Send + Sync + 'static {
    /// The answer to the core's question, as it reads it.
    fn answer(&self, after: Option<&str>, services: &[String]) -> String;
    /// What the core reports of the home.
    fn report(&self, claimed: bool, home_id: Option<&str>);
    /// Takes the announcement back and answers what waits.
    fn stop(&self);
}

impl Looking for HomeNetwork {
    fn answer(&self, after: Option<&str>, services: &[String]) -> String {
        self.changed_since(after, services).to_json()
    }

    fn report(&self, claimed: bool, home_id: Option<&str>) {
        HomeNetwork::report(self, claimed, home_id);
    }

    fn stop(&self) {
        HomeNetwork::stop(self);
    }
}

/// The home's network, from the manager's start to its stop.
pub struct Discovery<N: Looking = HomeNetwork> {
    shared: Arc<Shared<N>>,
    log: Log,
    starting: Mutex<Option<JoinHandle<()>>>,
}

struct Shared<N> {
    inner: Mutex<Inner<N>>,
    /// The network is there, or it is ending.
    news: Condvar,
}

struct Inner<N> {
    network: Option<Arc<N>>,
    claimed: bool,
    home_id: Option<String>,
    stopping: bool,
    asking: usize,
}

impl<N> Shared<N> {
    fn lock(&self) -> MutexGuard<'_, Inner<N>> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// One of the questions being answered.
struct Asking<'a, N>(&'a Shared<N>);

impl<N> Drop for Asking<'_, N> {
    fn drop(&mut self) {
        self.0.lock().asking -= 1;
    }
}

/// Starts on the home's network as `settings` says, if at all, with what the
/// file at `state_file` has of the home.
pub fn begin(
    settings: &Settings,
    state_file: &Path,
    host_id: &str,
) -> io::Result<Option<Arc<Discovery>>> {
    let Some(network) = settings.network.clone() else {
        return Ok(None);
    };
    if network.announce.is_none() {
        say!("mDNS: not announcing the home: the core answers this computer alone");
    }
    let log = said();
    let discovery = Discovery::new(state::home(state_file)?, log.clone());
    let core_port = settings.port.unwrap_or(CORE_PORT);
    let host_id = host_id.to_owned();
    let timing = settings.timing;
    discovery.start(
        timing.first_wait,
        timing.longest_wait,
        move |claimed, home_id| {
            let announced = network
                .announce
                .as_deref()
                .map(|service| announcement(service, &host_id, core_port, claimed, home_id));
            let options = Options {
                announcement: announced,
                log: log.clone(),
            };
            HomeNetwork::start_at(network.port, options).map_err(|error| error.to_string())
        },
    )?;
    Ok(Some(Arc::new(discovery)))
}

/// Says what the manager's parts hand it.
fn said() -> Log {
    Arc::new(|what: &str| say!("{what}"))
}

/// What the home is announced as, under `service`.
fn announcement(
    service: &str,
    host_id: &str,
    port: u16,
    claimed: bool,
    home_id: Option<&str>,
) -> Announcement {
    Announcement {
        service: service.into(),
        // Under another type it is being tried out, and must not pass for a
        // home.
        name: if service == SERVICE {
            "Sanctum".into()
        } else {
            "Sanctum test".into()
        },
        host_id: host_id.into(),
        home_id: home_id.map(str::to_owned),
        claimed,
        port,
    }
}

impl<N: Looking> Discovery<N> {
    fn new((claimed, home_id): (bool, Option<String>), log: Log) -> Self {
        let inner = Inner {
            network: None,
            claimed,
            home_id,
            stopping: false,
            asking: 0,
        };
        Self {
            shared: Arc::new(Shared {
                inner: Mutex::new(inner),
                news: Condvar::new(),
            }),
            log,
            starting: Mutex::new(None),
        }
    }

    /// Gets the network with `network`, which is given what to announce of the
    /// home, on a thread of its own: at once, and while that fails again after
    /// `first_wait`, doubling to `longest_wait`.
    fn start(
        &self,
        first_wait: Duration,
        longest_wait: Duration,
        mut network: impl FnMut(bool, Option<&str>) -> Result<N, String> + Send + 'static,
    ) -> io::Result<()> {
        let shared = Arc::clone(&self.shared);
        let log = Arc::clone(&self.log);
        let starting = vital("discovery", move || {
            let mut wait = first_wait;
            let mut failed = false;
            loop {
                let (claimed, home_id) = {
                    let inner = shared.lock();
                    if inner.stopping {
                        return;
                    }
                    (inner.claimed, inner.home_id.clone())
                };
                // A panic is a failed start like any other, tried again: it
                // must not end the manager, as one of a later worker doesn't.
                let started =
                    panic::catch_unwind(AssertUnwindSafe(|| network(claimed, home_id.as_deref())))
                        .unwrap_or_else(|_| Err("starting it panicked".into()));
                match started {
                    Ok(found) => {
                        let mut inner = shared.lock();
                        if !inner.stopping {
                            // It may have been reported while this started.
                            found.report(inner.claimed, inner.home_id.as_deref());
                            inner.network = Some(Arc::new(found));
                            shared.news.notify_all();
                            drop(inner);
                            if failed {
                                log("mDNS: started");
                            }
                        }
                        return;
                    }
                    Err(error) => {
                        if !failed {
                            log(&format!(
                                "mDNS: can't start, trying again until it does: {error}"
                            ));
                            failed = true;
                        }
                        drop(
                            shared
                                .news
                                .wait_timeout_while(shared.lock(), wait, |inner| !inner.stopping),
                        );
                        wait = (wait * 2).min(longest_wait);
                    }
                }
            }
        })?;
        *self.starting.lock().unwrap_or_else(PoisonError::into_inner) = Some(starting);
        Ok(())
    }

    /// Answers `GET /api/discovery`: what changed after the core's last
    /// answer of the services it names, waiting for news.
    pub fn sightings(&self, query: &str) -> Response {
        let Some((after, services)) = question(query) else {
            return Response::error(400, "That isn't a question it takes");
        };
        let mut inner = self.shared.lock();
        if inner.stopping {
            return Response::error(503, "This manager is stopping");
        }
        if inner.asking >= ASKING {
            return Response::error(503, "Too many are waiting for news");
        }
        inner.asking += 1;
        let _asking = Asking(&*self.shared);
        // Whoever has been told that nothing is found yet waits for that to
        // change, as with any other answer.
        if inner.network.is_none() && after.as_deref() == Some(NOT_YET) {
            inner = self
                .shared
                .news
                .wait_timeout_while(inner, WAIT, |inner| {
                    inner.network.is_none() && !inner.stopping
                })
                .unwrap_or_else(PoisonError::into_inner)
                .0;
        }
        let network = inner.network.clone();
        drop(inner);
        let body = match network {
            Some(network) => network.answer(after.as_deref(), &services),
            None => json!({
                "after": NOT_YET,
                "full": after.as_deref() != Some(NOT_YET),
                "found": [],
                "lost": [],
            })
            .to_string(),
        };
        Response {
            status: 200,
            body: Some(body),
        }
    }

    fn report(&self, claimed: bool, home_id: &str) {
        let mut inner = self.shared.lock();
        inner.claimed = claimed;
        inner.home_id = Some(home_id.to_owned());
        // Under the lock, so that reports arrive in their order.
        if let Some(network) = &inner.network {
            network.report(claimed, Some(home_id));
        }
    }

    /// Takes the announcement back and stops looking. Questions that wait are
    /// answered at once.
    pub fn stop(&self) {
        let network = {
            let mut inner = self.shared.lock();
            inner.stopping = true;
            inner.network.take()
        };
        self.shared.news.notify_all();
        if let Some(network) = network {
            network.stop();
        }
        let starting = self
            .starting
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take();
        if let Some(starting) = starting {
            let _ = starting.join();
        }
    }
}

impl<N: Looking> Drop for Discovery<N> {
    fn drop(&mut self) {
        self.stop();
    }
}

/// What only the core knows of the home, as it reports it: kept in the
/// manager's file, so that it is announced right after a restart.
pub struct Claimed {
    file: PathBuf,
    log: Log,
    /// Whether the last report couldn't be kept, which has been said.
    failing: AtomicBool,
}

impl Claimed {
    /// Keeps reports in the file at `file`.
    pub fn new(file: PathBuf) -> Self {
        Self {
            file,
            log: said(),
            failing: AtomicBool::new(false),
        }
    }

    /// Answers `PUT /api/claimed`: the report is kept and announced. A host
    /// that was claimed and no longer is was reset, which `reset` hears of
    /// first. The core says it again until it is taken.
    pub fn put<N: Looking>(
        &self,
        discovery: Option<&Discovery<N>>,
        reset: impl FnOnce() -> io::Result<()>,
        body: &[u8],
    ) -> Response {
        let Some((claimed, home_id)) = reported(body) else {
            return Response::error(400, "Invalid claimed state");
        };
        if let Err(error) = state::keep_home(&self.file, claimed, &home_id, reset) {
            // The core asks again for as long as this goes on.
            if !self.failing.swap(true, Ordering::SeqCst) {
                (self.log)(&format!(
                    "can't keep what the core reports of the home: {error}"
                ));
            }
            return Response::error(503, "The report couldn't be kept");
        }
        if self.failing.swap(false, Ordering::SeqCst) {
            (self.log)("what the core reports of the home is kept again");
        }
        if let Some(discovery) = discovery {
            discovery.report(claimed, &home_id);
        }
        Response::empty()
    }
}

/// Whether the host is claimed and the home's id, as a report says.
fn reported(body: &[u8]) -> Option<(bool, String)> {
    let body: Value = serde_json::from_slice(body).ok()?;
    let claimed = body.get("claimed")?.as_bool()?;
    let home_id = body.get("homeId")?.as_str()?;
    let is_id = (8..=64).contains(&home_id.len())
        && home_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-');
    is_id.then(|| (claimed, home_id.to_owned()))
}

/// The `after` and services of a question's query, or none for one it doesn't
/// take.
fn question(query: &str) -> Option<(Option<String>, Vec<String>)> {
    let (mut after, mut services) = (None, None);
    for pair in query.split('&').filter(|pair| !pair.is_empty()) {
        let (name, value) = pair.split_once('=').unwrap_or((pair, ""));
        let slot = match decoded(name).as_str() {
            "after" => &mut after,
            "services" => &mut services,
            _ => continue,
        };
        if slot.replace(decoded(value)).is_some() {
            return None;
        }
    }
    let services = services.unwrap_or_default();
    if after.as_ref().is_some_and(|after| after.len() > 100) || services.len() > 4_000 {
        return None;
    }
    let services: Vec<String> = match services.as_str() {
        "" => Vec::new(),
        list => list.split(',').map(str::to_owned).collect(),
    };
    let taken = services.len() <= 64 && services.iter().all(|each| is_service_type(each));
    taken.then_some((after, services))
}

/// A part of a query as it was before it was encoded.
fn decoded(text: &str) -> String {
    let raw = text.as_bytes();
    let mut bytes = Vec::with_capacity(raw.len());
    let mut at = 0;
    while at < raw.len() {
        let escaped = (raw[at] == b'%')
            .then(|| raw.get(at + 1..at + 3))
            .flatten()
            .filter(|pair| pair.iter().all(u8::is_ascii_hexdigit))
            .and_then(|pair| std::str::from_utf8(pair).ok())
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());
        match escaped {
            Some(byte) => {
                bytes.push(byte);
                at += 3;
            }
            None => {
                bytes.push(if raw[at] == b'+' { b' ' } else { raw[at] });
                at += 1;
            }
        }
    }
    String::from_utf8_lossy(&bytes).into_owned()
}
