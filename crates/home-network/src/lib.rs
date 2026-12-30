//! Finding devices on the home's network for the apps that look for them, and
//! announcing the home there.
//!
//! Apps never listen to the network themselves: the manager browses mDNS for
//! the services the core asks for, and keeps a sighting of each instance it
//! finds. The manager never calls the core, so the core asks: each answer
//! names this run of the manager and a number, and the core asks for what
//! changed after it. With nothing new, the answer waits up to 30 s.

mod access;
mod addresses;
mod announce;
mod book;
mod interfaces;
mod schedule;
mod sighting;
mod supervise;
#[cfg(test)]
mod tests;
mod worker;

use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime};

pub use access::State;
pub use announce::{Announcement, SERVICE};
pub use book::Answer;
pub use sighting::{Lost, Sighting, Txt, is_service_type};

use book::Book;
use schedule::Clock;
use worker::{Command, Config, Worker};

/// mDNS's port.
pub const PORT: u16 = mdns_sd::MDNS_PORT;

const WAIT: Duration = Duration::from_secs(30);
const MAX_SERVICES: usize = 64;

/// Where messages for the manager's log go.
pub type Log = Arc<dyn Fn(&str) + Send + Sync>;

/// How to start.
pub struct Options {
    /// What to announce, if anything.
    pub announcement: Option<Announcement>,
    /// Where messages go.
    pub log: Log,
}

/// What the calls and the worker's thread share.
pub(crate) struct Shared {
    inner: Mutex<Inner>,
    // Something changed, or it is ending.
    news: Condvar,
}

pub(crate) struct Inner {
    book: Book,
    state: State,
    closed: bool,
    // What to announce, as the core last reported it.
    announcement: Option<Announcement>,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        // A panic while it was held is for the supervisor to put right.
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The home's network: what is found on it, and the home announced there.
pub struct HomeNetwork {
    shared: Arc<Shared>,
    commands: flume::Sender<Command>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl HomeNetwork {
    /// Announces, and waits to be asked what to look for. Fails when mDNS's
    /// port can't be opened.
    pub fn start(options: Options) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        Self::start_at(PORT, options)
    }

    /// [`start`](Self::start) on another port than mDNS's, which no device
    /// listens on: for tests of what uses this.
    pub fn start_at(
        port: u16,
        options: Options,
    ) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let config = Config {
            port,
            physical: Arc::new(sanctum_platform::network::is_physical),
            networks: Box::new(interfaces::host_networks),
        };
        Self::start_on(config, options)
    }

    fn start_on(
        config: Config,
        options: Options,
    ) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let shared = Arc::new(Shared {
            inner: Mutex::new(Inner {
                book: Book::new(),
                state: State::default(),
                closed: false,
                announcement: options.announcement,
            }),
            news: Condvar::new(),
        });
        let (config, log) = (Arc::new(config), options.log);
        let clock = Clock::new(Instant::now(), SystemTime::now());
        let first = Worker::new(shared.clone(), log.clone(), config.clone(), clock.now())?;
        let (commands, received) = flume::unbounded();
        let held = shared.clone();
        let worker = thread::Builder::new()
            .name("home-network".to_string())
            .spawn(move || supervise::run(first, held, log, config, received, clock))?;
        Ok(Self {
            shared,
            commands,
            worker: Mutex::new(Some(worker)),
        })
    }

    /// What changed after `after`, which an earlier answer gave, looking for
    /// `services` from now on. Every sighting for an `after` of another run
    /// or one too old; with nothing new, it waits up to 30 s for something.
    pub fn changed_since(&self, after: Option<&str>, services: &[impl AsRef<str>]) -> Answer {
        self.answer_within(WAIT, after, services)
    }

    fn answer_within(
        &self,
        wait: Duration,
        after: Option<&str>,
        services: &[impl AsRef<str>],
    ) -> Answer {
        let mut wanted: Vec<&str> = Vec::new();
        for service in services.iter().map(AsRef::as_ref) {
            if is_service_type(service) && !wanted.contains(&service) {
                wanted.push(service);
            }
        }
        wanted.truncate(MAX_SERVICES);
        let mut inner = self.shared.lock();
        if !inner.closed {
            let change = inner.book.want(&wanted);
            if !change.added.is_empty() || !change.removed.is_empty() {
                // Sent under the lock, so the worker hears changes in order.
                let _ = self.commands.send(Command::Want {
                    added: change.added,
                    removed: change.removed,
                });
                self.shared.news.notify_all();
            }
        }
        if let Some(from) = inner.book.position(after) {
            inner = self
                .shared
                .news
                .wait_timeout_while(inner, wait, |inner| {
                    !inner.closed
                        && inner.book.position(after) == Some(from)
                        && inner.book.seq() == from
                })
                .unwrap_or_else(PoisonError::into_inner)
                .0;
        }
        // A burst while it waited may have outrun the changes kept, and a
        // failure may have begun a new run.
        let from = inner.book.position(after);
        inner.book.answer(from)
    }

    /// What the core reports: whether the host is claimed, and the id of the
    /// home it serves. The announcement follows.
    pub fn report(&self, claimed: bool, home_id: Option<&str>) {
        let home_id = home_id.map(str::to_string);
        let mut inner = self.shared.lock();
        if let Some(announcement) = &mut inner.announcement {
            announcement.claimed = claimed;
            announcement.home_id.clone_from(&home_id);
        }
        let _ = self.commands.send(Command::Report { claimed, home_id });
    }

    /// Whether finding and announcing can work.
    pub fn state(&self) -> State {
        self.shared.lock().state
    }

    /// Takes the announcement back and stops looking. Answers that wait
    /// return at once.
    pub fn stop(&self) {
        self.shared.lock().closed = true;
        self.shared.news.notify_all();
        let worker = self
            .worker
            .lock()
            .expect("no thread panics holding it")
            .take();
        if let Some(worker) = worker {
            let _ = self.commands.send(Command::Stop);
            let _ = worker.join();
        }
    }
}

impl Drop for HomeNetwork {
    fn drop(&mut self) {
        self.stop();
    }
}
