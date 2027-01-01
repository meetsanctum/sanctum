//! The apps in one of the two programs: which run, what was asked for them and
//! isn't answered yet, and how the others ended.

use std::collections::BTreeMap;
use std::io;
use std::sync::mpsc::{self, Receiver, Sender, SyncSender};
use std::time::Duration;

use crate::apps::{Asked, Used};
use crate::groups::{App, AppEvent, Cause, Command, Ended, Input, Priority, Said};
use crate::groups::{harmless, logged, written};
use crate::keep::{Kept, Pipes};
use crate::logs::Log;
use crate::reach::{Named, Reach};

/// How many pieces of news from a group's program may wait in the queue. While
/// they do, no more of its output is read, and the pipe holds it back.
const WAITING_NEWS: usize = 64;

/// An app to start in one of the groups, with the policy its reach is from.
pub type Start = (Priority, App, Option<Named>);

/// Where a start or a change of reach is answered once it holds. It is dropped
/// if the manager ends first.
pub type Answer = SyncSender<Result<Run, Refused>>;

/// One run of an app.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Run {
    /// Counts the starts across both groups.
    pub number: u64,
    /// It was running already, and goes on.
    pub is_kept: bool,
}

/// Why an app wasn't started, or its reach not changed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refused {
    /// It runs already.
    Runs,
    /// Its group's program isn't running.
    ProgramDown,
    /// It ended, or this run of it did.
    Over,
    /// A newer policy holds.
    Stale,
    /// The program, or the manager as it ends, said nothing in time.
    Late,
}

/// How an app stands.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Running,
    Ended(Ended),
    /// It hasn't run since this manager started, or was removed.
    Unknown,
}

/// A group's program and the apps in it.
pub struct Group {
    pub priority: Priority,
    pub program: Kept,
    pub log: Log,
    pub input: Option<Input>,
    /// The places the program's news takes in the queue. Dropping this lets
    /// its reader go on, and drop what it would have queued.
    pub news: Option<Receiver<()>>,
    apps: BTreeMap<String, Running>,
    ended: BTreeMap<String, Ended>,
    asked: Asked,
}

/// An app that runs.
struct Running {
    run: u64,
    app: App,
    /// Which policy what it may reach is from.
    policy: Option<Named>,
    /// Who waits for the last reach its program was told. One at a time is
    /// asked for, so another only comes once this one gave up.
    reaching: Option<Reaching>,
    /// Who waits for its end, one at a time as well.
    stopping: Option<SyncSender<()>>,
}

struct Reaching {
    count: u64,
    answer: Answer,
    run: Run,
    /// What to say if the app ends first.
    over: Result<Run, Refused>,
}

impl Group {
    pub fn new(priority: Priority, program: Kept, log: Log) -> Self {
        Self {
            priority,
            program,
            log,
            input: None,
            news: None,
            apps: BTreeMap::new(),
            ended: BTreeMap::new(),
            asked: Asked::default(),
        }
    }

    /// Takes the pipes of the program just started. What it says of apps goes
    /// to `tell`, and `output_done` is dropped after the last of it.
    pub fn listen(
        &mut self,
        pipes: Pipes,
        tell: impl Fn(Said) + Send + 'static,
        output_done: Sender<()>,
    ) -> io::Result<()> {
        self.log.follow(pipes.stderr);
        self.input = pipes.stdin.map(Input::new).transpose()?;
        let (places, news): (SyncSender<()>, _) = mpsc::sync_channel(WAITING_NEWS);
        self.news = Some(news);
        self.log.read_whole(pipes.stdout, move |log, line| {
            // Dropped only after the reader has forwarded its last message.
            let _output_done = &output_done;
            match serde_json::from_slice::<Said>(line) {
                // Written here: however much apps log, none of it waits in
                // memory.
                Ok(Said::Log { id, line }) => log.line(logged(&id, &line).as_bytes()),
                Ok(said) => {
                    // Waits while the queue has no place for it.
                    if places.send(()).is_ok() {
                        tell(said);
                    }
                }
                // Kept with what else it writes.
                Err(_) => log.line(line),
            }
        })
    }

    pub fn state(&self, id: &str) -> State {
        if self.apps.contains_key(id) {
            return State::Running;
        }
        match self.ended.get(id) {
            Some(ended) => State::Ended(*ended),
            None => State::Unknown,
        }
    }

    /// Starts an app as the run `number`, or lets the one that runs go on,
    /// where it is the same and `keep` allows it. `count` is higher than any
    /// reach this program was told of before.
    pub fn start(&mut self, start: Start, keep: bool, number: u64, count: u64, answer: Answer) {
        let (_, mut app, policy) = start;
        let Some(input) = &self.input else {
            let _ = answer.try_send(Err(Refused::ProgramDown));
            return;
        };
        if let Some(running) = self.apps.get_mut(&app.id) {
            if !keep || !running.app.is_as(&app) {
                let _ = answer.try_send(Err(Refused::Runs));
                return;
            }
            let run = Run {
                number: running.run,
                is_kept: true,
            };
            // Without a policy, what it could reach before it no longer may.
            let before = running.app.reach.as_ref().map(|_| Reach::nothing());
            if let Some(reach) = app.reach.or(before) {
                let then = Reaching {
                    count,
                    answer,
                    run,
                    over: Ok(run),
                };
                running.change(input, policy, reach, then);
            } else {
                let _ = answer.try_send(Ok(run));
            }
            return;
        }
        let run = Run {
            number,
            is_kept: false,
        };
        let reaching = match &mut app.reach {
            Some(reach) => {
                reach.count = count;
                Some(Reaching {
                    count,
                    answer,
                    run,
                    // It did start, and how it ended is there to ask.
                    over: Ok(run),
                })
            }
            None => {
                let _ = answer.try_send(Ok(run));
                None
            }
        };
        input.send(&Command::Start(app.clone()));
        self.ended.remove(&app.id);
        self.apps.insert(
            app.id.clone(),
            Running {
                run: number,
                app,
                policy,
                reaching,
                stopping: None,
            },
        );
    }

    /// Changes what the run `number` of an app may reach. False if the app
    /// isn't in this group.
    pub fn reach(
        &mut self,
        id: &str,
        number: u64,
        policy: Named,
        reach: Reach,
        count: u64,
        answer: &Answer,
    ) -> bool {
        let (Some(input), Some(running)) = (&self.input, self.apps.get_mut(id)) else {
            return false;
        };
        let refused = if running.run != number {
            Some(Refused::Over)
        } else if running
            .policy
            .as_ref()
            .is_none_or(|held| held.core != policy.core || held.count >= policy.count)
        {
            Some(Refused::Stale)
        } else {
            None
        };
        if let Some(refused) = refused {
            let _ = answer.try_send(Err(refused));
            return true;
        }
        let then = Reaching {
            count,
            answer: answer.clone(),
            run: Run {
                number,
                is_kept: true,
            },
            over: Err(Refused::Over),
        };
        running.change(input, Some(policy), reach, then);
        true
    }

    /// Asks an app to stop, and answers once it has ended. False if it isn't in
    /// this group.
    pub fn stop(&mut self, id: &str, within: Duration, answer: &SyncSender<()>) -> bool {
        let Some(running) = self.apps.get_mut(id) else {
            return false;
        };
        running.stopping = Some(answer.clone());
        if let Some(input) = &self.input {
            input.send(&Command::Stop {
                id: id.into(),
                within_ms: within.as_millis().try_into().unwrap_or(u64::MAX),
            });
        }
        true
    }

    /// Asks what an app uses. False if it isn't in this group.
    pub fn ask_usage(&mut self, id: &str, answer: &SyncSender<Used>) -> bool {
        let (Some(input), true) = (&self.input, self.apps.contains_key(id)) else {
            return false;
        };
        input.send(&Command::Usage { id: id.into() });
        self.asked.add(id.into(), answer.clone());
        true
    }

    /// Forgets how an app ended.
    pub fn forget(&mut self, id: &str) {
        self.ended.remove(id);
    }

    /// Takes in news of an app, which counts only for one that is in this
    /// program.
    pub fn said(&mut self, said: Said, apps: &mut impl FnMut(AppEvent)) {
        match said {
            Said::Started { id } if self.apps.contains_key(&id) => apps(AppEvent::Started { id }),
            Said::Ended {
                id,
                code,
                reason,
                cause,
            } if self.apps.contains_key(&id) => {
                let reason = harmless(&id, &reason);
                self.over(id, Ended { code, cause }, reason, apps);
            }
            Said::Reaches { id, count } if self.apps.contains_key(&id) => {
                let reaching = self
                    .apps
                    .get_mut(&id)
                    .and_then(|app| app.reaching.take_if(|reaching| reaching.count == count));
                if let Some(Reaching { answer, run, .. }) = reaching {
                    let _ = answer.try_send(Ok(run));
                }
            }
            Said::Usage { id, mut used } if self.apps.contains_key(&id) => {
                used.run = self.apps[&id].run;
                self.asked.answer(&id, used);
            }
            Said::Started { id }
            | Said::Ended { id, .. }
            | Said::Reaches { id, .. }
            | Said::Usage { id, .. } => {
                let id = written(&id);
                let left_out = format!("left out news of {id}, which isn't in this program");
                self.log.line(left_out.as_bytes());
            }
            // Written by the reader, as it arrived.
            Said::Log { .. } => {}
        }
    }

    /// The program is gone, and every app in it with it, whatever they did.
    pub fn gone(&mut self, reason: &str, apps: &mut impl FnMut(AppEvent)) {
        self.input = None;
        self.news = None;
        self.asked.clear();
        let ended = Ended {
            code: None,
            cause: Cause::Program,
        };
        while let Some(id) = self.apps.keys().next().cloned() {
            self.over(id, ended, reason.into(), apps);
        }
    }

    /// An app has ended. Whoever waits hears of it once it is written down.
    fn over(&mut self, id: String, ended: Ended, reason: String, apps: &mut impl FnMut(AppEvent)) {
        let running = self.apps.remove(&id);
        self.asked.forget(&id);
        self.ended.insert(id.clone(), ended);
        if let Some(running) = running {
            if let Some(Reaching { answer, over, .. }) = running.reaching {
                let _ = answer.try_send(over);
            }
            if let Some(stopping) = running.stopping {
                let _ = stopping.try_send(());
            }
        }
        let code = ended.code;
        apps(AppEvent::Ended { id, code, reason });
    }
}

impl Running {
    /// Tells the program what the app may reach from now on.
    fn change(&mut self, input: &Input, policy: Option<Named>, mut reach: Reach, then: Reaching) {
        reach.count = then.count;
        input.send(&Command::Reach {
            id: self.app.id.clone(),
            reach: reach.clone(),
        });
        self.app.reach = Some(reach);
        self.policy = policy;
        self.reaching = Some(then);
    }
}
