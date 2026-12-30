//! The thread that asks the network on schedule, takes in what answers, and
//! keeps the home announced.
//!
//! The mDNS library tells of an instance only when something about it is new,
//! and asks again on a schedule of its own. So each question drops what the
//! library knows of the service and browses afresh, which makes every answer
//! news, and shortly after turns the browse into one that only listens, which
//! ends the library's own questions.
//!
//! A worker has one daemon of the library's. It ends when that daemon's
//! thread is gone, or when a fresh one has to take over, and dropping it takes
//! the announcement back and ends the daemon.
//!
//! Its `name` module holds on to the announced name.

mod name;

use std::collections::BTreeSet;
use std::collections::btree_map::{BTreeMap, Entry};
use std::net::{IpAddr, Ipv4Addr};
use std::ops::Deref;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use flume::{Receiver, Selector};
use mdns_sd::{
    DaemonEvent, IfKind, IfPredicate, Metrics, ResolvedService, ServiceDaemon, ServiceEvent,
};

use crate::access::{Access, State, send_nothing};
use crate::addresses::HostNetworks;
use crate::announce::Announcement;
use crate::schedule::{Clock, Round};
use crate::sighting::{Heard, txt_within_limits};
use crate::{Log, Shared};
use name::{instance_name, unescape};

// A burst of answers is taken in once.
const SETTLE: Duration = Duration::from_millis(250);
// After the library has sent a question, and before it would ask again.
const LISTEN_AFTER: Duration = Duration::from_millis(500);
const LOOK_AT_NETWORKS: Duration = Duration::from_secs(5);
// How long a report waits for the library's word that what was registered
// before is announced. Probing for it takes about a second, and another if it
// has to make way for another's probe.
const ANNOUNCED_WITHIN: Duration = Duration::from_secs(3);
// macOS can keep a socket just opened from hearing anything for more than half
// a second, when many open at once, and the library has done probing for a
// name 750 ms after it is registered: it would not hear that the name is
// taken. So a fresh daemon waits before it registers a name to probe for. A
// socket deaf for longer than the wait still misses that.
const BEFORE_PROBING: Duration = Duration::from_secs(2);
// The library keeps the records of any answer, for any name, and some of them
// for as long as it runs. A home's network holds far fewer than this: past it,
// a fresh daemon takes over. The library counts them only once it has read all
// that waits for it, so a sender faster than it reads isn't held back by this
// until it pauses.
const MOST_RECORDS: i64 = 20_000;
const COUNT_RECORDS: Duration = Duration::from_millis(250);

pub(crate) enum Command {
    Want {
        added: Vec<String>,
        removed: Vec<String>,
    },
    Report {
        claimed: bool,
        home_id: Option<String>,
    },
    Stop,
}

/// Whether an interface, by its name and index, is one to use.
pub(crate) type Physical = Arc<dyn Fn(&str, u32) -> bool + Send + Sync>;

/// How a worker ended.
pub(crate) enum Ended {
    Stopped,
    /// The library's thread is gone.
    LibraryGone,
    /// A network has been joined: a fresh daemon is to announce this name
    /// there, probing for it from the start.
    Joined(String),
    /// The name is another's: a daemon that holds no other is to announce
    /// this one.
    Renamed(String),
    /// Another home is announced under this name too: a fresh daemon is to
    /// ask for it again. With when this was.
    Contested(String, Duration),
    /// The library holds more records than a home's network has. With the
    /// name it had, and whether that was announced.
    Flooded(String, bool),
}

/// Where to look, which a test narrows.
pub(crate) struct Config {
    pub port: u16,
    pub physical: Physical,
    pub networks: Box<dyn Fn() -> HostNetworks + Send + Sync>,
}

struct Search {
    round: Round,
    events: Option<Receiver<ServiceEvent>>,
    listen_at: Option<Duration>,
}

// Owns the library's thread even while a worker is still being built.
struct Daemon(ServiceDaemon);

impl Deref for Daemon {
    type Target = ServiceDaemon;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl Drop for Daemon {
    fn drop(&mut self) {
        if let Ok(done) = retrying(|| self.shutdown()) {
            let _ = done.recv_timeout(Duration::from_secs(2));
        }
    }
}

enum Woke {
    Command(Command),
    Daemon(Option<DaemonEvent>),
    Found(String, Option<ServiceEvent>),
    Watched(Option<ServiceEvent>),
    Counted(Option<Metrics>),
    Due,
}

pub(crate) struct Worker {
    shared: Arc<Shared>,
    log: Log,
    config: Arc<Config>,
    daemon: Daemon,
    monitor: Receiver<DaemonEvent>,
    announcement: Option<Announcement>,
    // The name it has now, and the one the library knows it by.
    announced_as: String,
    registered: Option<String>,
    // When to register, for the first time, a name that is to be probed for.
    register_at: Option<Duration>,
    // When what was last registered was, until the library says it has
    // announced it, and whether it has announced anything under this name.
    awaiting: Option<Duration>,
    was_announced: bool,
    // What is heard of the type announced, while no search is for it, and
    // whether that browse asks.
    watch: Option<Receiver<ServiceEvent>>,
    watch_asks: bool,
    // The names other homes have been heard under, and when this one's was
    // last asked for again, by this worker or one before.
    others: BTreeSet<String>,
    pub asked_again: Option<Duration>,
    // A report still to be announced.
    changed: bool,
    // When to count the library's records again, and the count asked for.
    count_at: Duration,
    counting: Option<Receiver<Metrics>>,
    searches: BTreeMap<String, Search>,
    now: Duration,
    access: Access,
    networks: HostNetworks,
    look_at: Duration,
    settle_at: Option<Duration>,
}

// The library's queue of commands is short.
fn retrying<T>(mut call: impl FnMut() -> mdns_sd::Result<T>) -> mdns_sd::Result<T> {
    let mut tries = 0;
    loop {
        match call() {
            Err(mdns_sd::Error::Again) if tries < 200 => {
                tries += 1;
                thread::sleep(Duration::from_millis(5));
            }
            done => return done,
        }
    }
}

fn heard_of(resolved: &ResolvedService) -> Heard {
    let host = resolved.host.strip_suffix('.').unwrap_or(&resolved.host);
    let txt = resolved
        .txt_properties
        .iter()
        .map(|property| {
            let value = property.val().map(String::from_utf8_lossy);
            (property.key().to_string(), value.unwrap_or_default().into())
        })
        .collect();
    Heard {
        host: unescape(host),
        port: resolved.port,
        addresses: resolved
            .addresses
            .iter()
            .filter_map(|address| match address.to_ip_addr() {
                IpAddr::V4(address) => Some(address),
                IpAddr::V6(_) => None,
            })
            .collect(),
        txt: txt_within_limits(txt),
    }
}

impl Worker {
    /// A worker that asks for every service wanted, and announces what is to
    /// be announced.
    pub fn new(
        shared: Arc<Shared>,
        log: Log,
        config: Arc<Config>,
        now: Duration,
    ) -> mdns_sd::Result<Self> {
        let daemon = Daemon(ServiceDaemon::new_with_port(config.port)?);
        let physical = config.physical.clone();
        retrying(|| daemon.disable_interface(IfKind::All))?;
        let physical = IfKind::Predicate(IfPredicate::new(move |interface| {
            physical(&interface.name, interface.index.unwrap_or(0))
        }));
        retrying(|| daemon.enable_interface(physical.clone()))?;
        let monitor = retrying(|| daemon.monitor())?;
        let (announcement, services) = {
            let inner = shared.lock();
            let services = inner.book.services().map(str::to_string).collect();
            (inner.announcement.clone(), services)
        };
        let mut worker = Self {
            shared,
            log,
            networks: (config.networks)(),
            config,
            daemon,
            monitor,
            announced_as: announcement
                .as_ref()
                .map(|announcement| announcement.name.clone())
                .unwrap_or_default(),
            announcement,
            registered: None,
            register_at: None,
            awaiting: None,
            was_announced: false,
            watch: None,
            watch_asks: false,
            others: BTreeSet::new(),
            asked_again: None,
            changed: false,
            count_at: now + COUNT_RECORDS,
            counting: None,
            searches: BTreeMap::new(),
            now,
            access: Access::default(),
            look_at: now + LOOK_AT_NETWORKS,
            settle_at: None,
        };
        worker.want(services, Vec::new());
        Ok(worker)
    }

    /// Takes over the name a worker before had, and whether it was announced.
    pub fn carry_on(&mut self, name: String, announced: bool) {
        if let Some(announcement) = &mut self.announcement {
            announcement.name.clone_from(&name);
            self.announced_as = name;
            self.was_announced = announced;
        }
    }

    pub fn run(mut self, commands: &Receiver<Command>, clock: &mut Clock) -> Ended {
        if let Some(announcement) = &self.announcement {
            (self.log)(&format!(
                "mDNS: announcing {} \"{}\"",
                announcement.service, announcement.name
            ));
        }
        if self.was_announced {
            self.announce();
        } else {
            self.register_at = Some(self.now + BEFORE_PROBING);
        }
        self.watch();
        loop {
            if self.step() {
                (self.log)("mDNS: a new network; announcing from the start");
                let name = self.announced_as.clone();
                self.leave_quietly();
                return Ended::Joined(name);
            }
            if let Some(name) = self.name_after_claim() {
                (self.log)(&format!("mDNS: announcing as \"{name}\""));
                self.leave_quietly();
                return Ended::Renamed(name);
            }
            if self.ask_again_at().is_some_and(|at| self.now >= at) {
                let name = self.announced_as.clone();
                (self.log)(&format!(
                    "mDNS: another home is announced as \"{name}\" too; asking for the name again"
                ));
                self.leave_quietly();
                return Ended::Contested(name, self.now);
            }
            let woke = self.wait(commands);
            self.tick(clock);
            match woke {
                Woke::Command(Command::Stop) => return Ended::Stopped,
                Woke::Command(Command::Want { added, removed }) => self.want(added, removed),
                Woke::Command(Command::Report { claimed, home_id }) => {
                    self.report(claimed, home_id);
                }
                Woke::Daemon(Some(event)) => {
                    if let Some(name) = self.hear_library(event) {
                        self.leave_quietly();
                        return Ended::Renamed(name);
                    }
                }
                Woke::Counted(counts) => {
                    self.counting = None;
                    if counts.is_some_and(|counts| records_in(&counts) > MOST_RECORDS) {
                        let (name, announced) = (self.announced_as.clone(), self.was_announced);
                        self.leave_quietly();
                        return Ended::Flooded(name, announced);
                    }
                }
                Woke::Due => {}
                Woke::Daemon(None) => return Ended::LibraryGone,
                Woke::Found(service, event) => self.found(&service, event),
                Woke::Watched(Some(event)) => self.watched(event),
                // The library drops a browse that falls behind.
                Woke::Watched(None) => {
                    self.watch = None;
                    self.watch();
                }
            }
        }
    }

    // Moves the clock on. After sleep, everything is asked and announced
    // again, and the networks looked at.
    fn tick(&mut self, clock: &mut Clock) {
        let slept = clock.tick(Instant::now(), SystemTime::now());
        self.now = clock.now();
        if slept {
            self.ask_at_once();
            self.announce();
            self.look_at = self.now;
        }
    }

    // Does what is due. True where a fresh worker has to take over.
    fn step(&mut self) -> bool {
        let now = self.now;
        if now >= self.look_at {
            self.look_at = now + LOOK_AT_NETWORKS;
            let networks = (self.config.networks)();
            // Wi-Fi that connects later, or a new address.
            if networks != self.networks {
                // The library would announce on a joined network what it was
                // given last without probing for the name, once that has been
                // announced elsewhere.
                let joined = networks
                    .home
                    .iter()
                    .any(|subnet| !self.networks.home.contains(subnet));
                if joined && self.was_announced {
                    return true;
                }
                self.networks = networks;
                self.take();
                self.ask_at_once();
                self.probe();
            }
        }
        if self.register_at.is_some_and(|at| now >= at) {
            self.register_at = None;
            self.take_a_free_name();
            self.announce();
        }
        // A report waits until what was registered before is announced, so
        // that the library's word is about one registration at a time.
        if self.changed && self.awaiting.is_none_or(|at| now >= at + ANNOUNCED_WITHIN) {
            self.announce();
        }
        if now >= self.access.due() {
            self.probe();
        }
        // The count comes in through the wait, so nothing waits on it.
        if now >= self.count_at {
            self.count_at = now + COUNT_RECORDS;
            if self.counting.is_none() {
                self.counting = self.daemon.get_metrics().ok();
            }
        }
        let mut listen = Vec::new();
        let mut ask = Vec::new();
        for (service, search) in &self.searches {
            if search.listen_at.is_some_and(|at| now >= at) {
                listen.push(service.clone());
            }
            if now >= search.round.due() {
                ask.push(service.clone());
            }
        }
        listen.iter().for_each(|service| self.listen(service));
        ask.iter().for_each(|service| self.ask(service));
        if self.settle_at.is_some_and(|at| now >= at) {
            self.take();
        }
        false
    }

    fn wait(&self, commands: &Receiver<Command>) -> Woke {
        let searches = self.searches.values();
        let due = searches
            .flat_map(|search| [Some(search.round.due()), search.listen_at])
            .flatten()
            .chain(self.settle_at)
            .chain(self.register_at)
            .chain(self.ask_again_at())
            .chain(
                self.awaiting
                    .filter(|_| self.changed)
                    .map(|at| at + ANNOUNCED_WITHIN),
            )
            .chain([self.look_at, self.access.due(), self.count_at])
            .min()
            .unwrap_or_default();
        let mut selector = Selector::new()
            .recv(commands, |command| {
                Woke::Command(command.unwrap_or(Command::Stop))
            })
            .recv(&self.monitor, |event| Woke::Daemon(event.ok()));
        for (service, search) in &self.searches {
            if let Some(events) = &search.events {
                selector = selector.recv(events, |event| Woke::Found(service.clone(), event.ok()));
            }
        }
        if let Some(events) = &self.watch {
            selector = selector.recv(events, |event| Woke::Watched(event.ok()));
        }
        if let Some(counting) = &self.counting {
            selector = selector.recv(counting, |counts| Woke::Counted(counts.ok()));
        }
        selector
            .wait_timeout(due.saturating_sub(self.now))
            .unwrap_or(Woke::Due)
    }

    fn want(&mut self, added: Vec<String>, removed: Vec<String>) {
        for service in removed {
            let _ = retrying(|| self.daemon.stop_browse(&format!("{service}.local.")));
            self.searches.remove(&service);
            (self.log)(&format!("discovery: no longer looking for {service}"));
        }
        for service in added {
            if let Entry::Vacant(entry) = self.searches.entry(service) {
                (self.log)(&format!("discovery: looking for {}", entry.key()));
                entry.insert(Search {
                    round: Round::starting(self.now),
                    events: None,
                    listen_at: None,
                });
            }
        }
        self.watch();
    }

    // Asks for a service, browsing afresh so that every answer is news.
    fn ask(&mut self, service: &str) {
        let now = self.now;
        let Some(search) = self.searches.get_mut(service) else {
            return;
        };
        let new_round = search.round.ask(now);
        // Keep answers still settling, before dropping what is known.
        if new_round || self.settle_at.is_some() {
            self.take();
        }
        self.shared.lock().book.forget(service);
        let kind = format!("{service}.local.");
        let _ = retrying(|| self.daemon.stop_browse(&kind));
        let events = retrying(|| self.daemon.browse(&kind));
        if let Some(search) = self.searches.get_mut(service) {
            search.events = events.ok();
            search.listen_at = Some(now + LISTEN_AFTER);
        }
    }

    // Keeps listening without the library's own questions.
    fn listen(&mut self, service: &str) {
        let events = retrying(|| self.daemon.browse_cache(&format!("{service}.local.")));
        let Some(search) = self.searches.get_mut(service) else {
            return;
        };
        search.listen_at = None;
        let before = std::mem::replace(&mut search.events, events.ok());
        if let Some(before) = before {
            before
                .try_iter()
                .for_each(|event| self.hear(service, event));
        }
    }

    fn found(&mut self, service: &str, event: Option<ServiceEvent>) {
        let Some(events) = self.searches.get(service).and_then(|s| s.events.clone()) else {
            return;
        };
        match event {
            Some(event) => {
                self.hear(service, event);
                events
                    .try_iter()
                    .for_each(|event| self.hear(service, event));
            }
            // The library drops a browse that falls behind; the next question
            // starts another.
            None => {
                if let Some(search) = self.searches.get_mut(service) {
                    search.events = None;
                }
            }
        }
    }

    fn hear(&mut self, service: &str, event: ServiceEvent) {
        let ServiceEvent::ServiceResolved(resolved) = event else {
            return;
        };
        let Some(name) = instance_name(&resolved.fullname, service) else {
            return;
        };
        self.notice(service, &resolved);
        let now = self.now;
        self.shared
            .lock()
            .book
            .hear(service, &name, heard_of(&resolved), now);
        self.settle_at.get_or_insert(now + SETTLE);
    }

    fn take(&mut self) {
        self.settle_at = None;
        let mut inner = self.shared.lock();
        let before = inner.book.seq();
        inner.book.take(self.now, &self.networks);
        if inner.book.seq() != before {
            self.shared.news.notify_all();
        }
    }

    fn ask_at_once(&mut self) {
        let now = self.now;
        for search in self.searches.values_mut() {
            search.round = Round::starting(now);
        }
    }

    fn probe(&mut self) {
        let from: Vec<Ipv4Addr> = self
            .networks
            .home
            .iter()
            .map(|subnet| subnet.address)
            .filter(|address| !address.is_link_local())
            .collect();
        let reach = send_nothing(&from, self.config.port);
        let recovered = self.access.take(self.now, reach);
        // What was said of the network before outlives a worker, so that
        // each change is said once.
        let before = self.shared.lock().state;
        let state = self.access.next_state(before, reach);
        if state != before {
            self.shared.lock().state = state;
            match state {
                State::Blocked => (self.log)("mDNS: the system refuses the home's network"),
                State::NoNetwork => (self.log)("mDNS: no network"),
                State::Open => (self.log)("mDNS: the home's network is there"),
            }
        }
        // What was asked and announced meanwhile went nowhere.
        if recovered {
            self.ask_at_once();
            self.announce();
        }
    }

    // The name is probed for until it has been announced, and never by this
    // daemon after that. A change is announced as it is (RFC 6762 section
    // 8.4): while probing, the library takes its own last announcement, heard
    // late, for another's claim to the name, and sends no goodbye.
    fn announce(&mut self) {
        self.changed = false;
        // The first registration, still to come, takes what has changed by then.
        if self.register_at.is_some() {
            return;
        }
        let Some(announcement) = &self.announcement else {
            return;
        };
        let probe = !self.was_announced;
        let registered = announcement.info().and_then(|mut info| {
            info.set_requires_probe(probe);
            let fullname = info.get_fullname().to_string();
            retrying(|| self.daemon.register(info.clone())).map(|()| fullname)
        });
        match registered {
            Ok(fullname) => {
                self.registered = Some(fullname);
                self.awaiting = Some(self.now);
            }
            Err(error) => (self.log)(&format!("mDNS: not announcing: {error}")),
        }
    }

    fn report(&mut self, claimed: bool, home_id: Option<String>) {
        let Some(announcement) = &mut self.announcement else {
            return;
        };
        if claimed == announcement.claimed && home_id == announcement.home_id {
            return;
        }
        announcement.claimed = claimed;
        announcement.home_id = home_id;
        let home = announcement.home_id.as_ref();
        (self.log)(&format!(
            "mDNS: announcing claimed={}{}",
            u8::from(claimed),
            home.map(|home| format!(" home={home}")).unwrap_or_default()
        ));
        self.changed = true;
    }

    // Ends without a goodbye. After a rename the library's own could still
    // name the first name, another's, and on a network just joined one could
    // take another home of that name off it; after a flood the home is to
    // stay listed. A daemon on no interface sends none.
    fn leave_quietly(&mut self) {
        self.registered = None;
        let _ = retrying(|| self.daemon.disable_interface(IfKind::All));
    }
}

fn records_in(counts: &Metrics) -> i64 {
    counts
        .iter()
        .filter(|(kind, _)| kind.starts_with("cached-"))
        .map(|(_, count)| count)
        .sum()
}

// Takes the announcement back before the daemon ends, so that the next
// daemon doesn't find the name taken.
impl Drop for Worker {
    fn drop(&mut self) {
        let patience = Duration::from_secs(2);
        if let Some(fullname) = &self.registered
            && let Ok(done) = retrying(|| self.daemon.unregister(fullname))
            && done.recv_timeout(patience).is_ok()
        {
            // The goodbye is sent once more, 120 ms later.
            thread::sleep(Duration::from_millis(200));
        }
    }
}

#[cfg(test)]
mod tests {
    use std::panic::{self, AssertUnwindSafe};
    use std::sync::{Condvar, Mutex};

    use super::*;
    use crate::Inner;
    use crate::book::Book;
    use crate::sighting::Lost;

    #[test]
    fn shuts_the_daemon_down_when_starting_panics() {
        let shared = Arc::new(Shared {
            inner: Mutex::new(Inner {
                book: Book::new(),
                state: State::default(),
                closed: false,
                announcement: None,
            }),
            news: Condvar::new(),
        });
        let physical: Physical = Arc::new(|_, _| false);
        let held_by_daemon = Arc::downgrade(&physical);
        let config = Arc::new(Config {
            port: 0,
            physical,
            networks: Box::new(|| panic!("on purpose")),
        });
        let started = panic::catch_unwind(AssertUnwindSafe(move || {
            Worker::new(shared, Arc::new(|_| {}), config, Duration::ZERO)
        }));
        match started {
            Err(panic) => assert_eq!(panic.downcast_ref::<&str>(), Some(&"on purpose")),
            Ok(Err(error)) => panic!("starting the daemon failed: {error}"),
            Ok(Ok(_)) => panic!("starting did not panic"),
        }
        // The library keeps the interface predicate until its thread ends.
        let until = Instant::now() + Duration::from_secs(2);
        while held_by_daemon.strong_count() != 0 && Instant::now() < until {
            thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(held_by_daemon.strong_count(), 0);
    }

    #[test]
    fn retained_sightings_expire_after_a_worker_is_replaced() {
        const SERVICE: &str = "_example-expire._tcp";
        let networks = HostNetworks::default();
        let mut clock = Clock::new(Instant::now(), SystemTime::now());
        let advance = |clock: &mut Clock, seconds: u64| {
            let (steady, wall) = (Instant::now(), SystemTime::now());
            clock.tick(steady, wall);
            for second in (10..=seconds).step_by(10) {
                let passed = Duration::from_secs(second);
                clock.tick(steady + passed, wall + passed);
            }
        };
        advance(&mut clock, 24 * 60 * 60);
        let mut book = Book::new();
        book.want(&[SERVICE]);
        book.hear(
            SERVICE,
            "kitchen",
            Heard {
                host: "kitchen.local".to_string(),
                port: 8080,
                addresses: vec!["192.168.1.40".parse().unwrap()],
                txt: Some(crate::Txt(Vec::new())),
            },
            clock.now(),
        );
        book.take(clock.now(), &networks);
        let after = book.answer(None).after;
        let shared = Arc::new(Shared {
            inner: Mutex::new(Inner {
                book,
                state: State::default(),
                closed: false,
                announcement: None,
            }),
            news: Condvar::new(),
        });
        let config = Arc::new(Config {
            port: 0,
            physical: Arc::new(|_, _| false),
            networks: Box::new(move || networks.clone()),
        });
        // Each replacement asks afresh, with the same clock as its predecessor.
        for (seconds, expired) in [(9 * 60, false), (60, true)] {
            advance(&mut clock, seconds);
            let mut worker = Worker::new(
                shared.clone(),
                Arc::new(|_| {}),
                config.clone(),
                clock.now(),
            )
            .unwrap();
            worker.take();
            let inner = shared.lock();
            let answer = inner.book.answer(inner.book.position(Some(&after)));
            assert_eq!(
                answer.lost,
                if expired {
                    vec![Lost {
                        service: SERVICE.to_string(),
                        name: "kitchen".to_string(),
                    }]
                } else {
                    Vec::new()
                }
            );
            assert_eq!(inner.book.answer(None).found.len(), usize::from(!expired));
        }
    }
}
