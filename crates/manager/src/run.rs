//! The manager at work: it starts the core and the two programs apps run in,
//! starts them again when they end, and ends them when it is asked to stop.
//! One thread takes everything that happens in turn, but for what goes into
//! the logs.
//!
//! Its queue has no limit, so that neither a [`Handle`] nor a program's watcher
//! ever waits. A group's program writes as fast as it likes, though, so its
//! news has a few places in that queue and no more.

use std::io;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, SyncSender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use sanctum_platform::program::{Ending, Program};
use sanctum_platform::socket::{self, Listener};

use crate::api::{self, Facts};
use crate::apps::Used;
use crate::audit::{Audit, Entry};
use crate::certificate::{Authority, Now};
use crate::discovery::{self, Claimed, Discovery, Network};
use crate::folders::Folders;
use crate::groups::{AppEvent, Priority, Said};
use crate::keep::{Kept, how};
use crate::logs::Log;
use crate::packages::{self, Packages};
use crate::reach::{IsHome, Named, Reach};
use crate::running::{Answer, Group, Refused, Run, Start, State};
use crate::server::{self, Server};
use crate::starts::{Starts, Turns};
use crate::threads::Vital;
use crate::{say, state};

/// The variables a program needs to find the temporary folder, passed on as
/// this program has them.
const PASSED_ON: [&str; 3] = ["TMPDIR", "TEMP", "TMP"];

/// How long to wait, once a program has ended, for the rest of its output.
const LAST_OUTPUT: Duration = Duration::from_secs(1);

/// What `sanctum run` is told.
pub struct Settings {
    /// The data folder.
    pub data: PathBuf,
    /// The Node program.
    pub node: PathBuf,
    /// The core's built entry file.
    pub core: PathBuf,
    /// The program apps run in.
    pub box_program: PathBuf,
    /// The folder of built apps this home can run; none for no apps.
    pub apps: Option<PathBuf>,
    /// The built modules apps' pages import; without them no page is served.
    pub kit: Option<PathBuf>,
    /// Which addresses can be a home's.
    pub is_home: IsHome,
    /// The core's port, where not its usual one.
    pub port: Option<u16>,
    /// The port smart speakers fetch from, where not the usual one.
    pub speaker_port: Option<u16>,
    /// The core serves plain HTTP rather than HTTPS with a certificate of the
    /// host CA's, and then this computer alone.
    pub plain_http: bool,
    /// The core serves this computer alone, not the home's network.
    pub this_computer_only: bool,
    /// What it does on the home's network; none for nothing at all.
    pub network: Option<Network>,
    /// How long the manager waits.
    pub timing: Timing,
}

/// How long the manager waits.
#[derive(Clone, Copy)]
pub struct Timing {
    /// Before starting a program that ended again, the first time.
    pub first_wait: Duration,
    /// And at most, while it keeps failing.
    pub longest_wait: Duration,
    /// A program that ran this long had not kept failing.
    pub settled: Duration,
    /// For the core to end once asked, before it is ended.
    pub core_grace: Duration,
    /// For a group's program.
    pub group_grace: Duration,
}

impl Default for Timing {
    fn default() -> Self {
        Self {
            first_wait: Duration::from_secs(1),
            longest_wait: Duration::from_secs(60),
            settled: Duration::from_secs(60),
            core_grace: Duration::from_secs(10),
            group_grace: Duration::from_secs(5),
        }
    }
}

/// What the manager takes in.
enum Event {
    Stop,
    Ended(Which, u64, Ending),
    Said(Priority, u64, Said),
    /// Whether one already running goes on comes with it.
    Start(Box<Start>, bool, Answer),
    Reach(String, u64, Named, Reach, Answer),
    /// Answered once it has ended.
    StopApp(String, Duration, SyncSender<()>),
    /// Its program doesn't end it.
    Stuck(String),
    Forget(String),
    AskState(String, SyncSender<State>),
    AskUsage(String, SyncSender<Used>),
}

/// How long the manager may take to look something up.
const LOOK: Duration = Duration::from_secs(5);

#[derive(Clone, Copy)]
enum Which {
    Core,
    Group(Priority),
}

/// Asks the manager for things, from any thread.
#[derive(Clone)]
pub struct Handle(Sender<Event>, Arc<Audit>);

impl Handle {
    /// Ends everything and returns from [`Manager::run`].
    pub fn stop(&self) {
        let _ = self.0.send(Event::Stop);
    }

    /// Starts an app. One already running goes on if it is the same and may,
    /// with the reach it has here.
    pub(crate) fn start(&self, start: Start, keep: bool, limit: Duration) -> Result<Run, Refused> {
        self.ask(limit, |answer| Event::Start(Box::new(start), keep, answer))
    }

    /// Changes what this run of an app may reach.
    pub(crate) fn reach(
        &self,
        id: &str,
        run: u64,
        policy: Named,
        reach: Reach,
        limit: Duration,
    ) -> Result<Run, Refused> {
        self.ask(limit, |answer| {
            Event::Reach(id.into(), run, policy, reach, answer)
        })
    }

    fn ask(&self, limit: Duration, event: impl FnOnce(Answer) -> Event) -> Result<Run, Refused> {
        let (answer, heard) = mpsc::sync_channel(1);
        let _ = self.0.send(event(answer));
        heard.recv_timeout(limit).unwrap_or(Err(Refused::Late))
    }

    /// Stops an app, which has `within` to end by itself, and waits for that.
    /// Whether it has ended after `limit`.
    pub(crate) fn stop_app(&self, id: &str, within: Duration, limit: Duration) -> bool {
        let (answer, over) = mpsc::sync_channel(1);
        let _ = self.0.send(Event::StopApp(id.into(), within, answer));
        over.recv_timeout(limit).is_ok()
    }

    /// Ends the program an app is in, which failed to end it.
    pub(crate) fn end_program_of(&self, id: &str) {
        let _ = self.0.send(Event::Stuck(id.into()));
    }

    /// Forgets how an app ended.
    pub(crate) fn forget(&self, id: &str) {
        let _ = self.0.send(Event::Forget(id.into()));
    }

    /// How an app stands. It runs, for all anyone knows, if nobody says.
    pub(crate) fn state(&self, id: &str) -> State {
        let (answer, heard) = mpsc::sync_channel(1);
        let _ = self.0.send(Event::AskState(id.into(), answer));
        heard.recv_timeout(LOOK).unwrap_or(State::Running)
    }

    /// Keeps something the manager did for Activity.
    pub fn record(&self, entry: Entry) {
        self.1.record(entry);
    }

    /// Asks an app's program what the app uses. `answer` is dropped if the app
    /// isn't running.
    pub(crate) fn ask_usage(&self, id: &str, answer: SyncSender<Used>) {
        let _ = self.0.send(Event::AskUsage(id.into(), answer));
    }
}

#[cfg(test)]
impl Handle {
    /// Of a manager that has gone.
    pub(crate) fn to_nobody(audit: Arc<Audit>) -> Self {
        Self(mpsc::channel().0, audit)
    }

    /// Of a manager with no running apps, answering state requests alone.
    pub(crate) fn to_idle(audit: Arc<Audit>) -> Self {
        let (sender, events) = mpsc::channel();
        std::thread::spawn(move || {
            while let Ok(event) = events.recv() {
                if let Event::AskState(_, answer) = event {
                    let _ = answer.send(State::Unknown);
                }
            }
        });
        Self(sender, audit)
    }
}

/// The manager of one data folder.
pub struct Manager {
    server: Server,
    discovery: Option<Arc<Discovery>>,
    sender: Sender<Event>,
    events: Receiver<Event>,
    timing: Timing,
    core: Kept,
    core_log: Log,
    /// Closing it asks the core to stop.
    core_input: Option<std::process::ChildStdin>,
    groups: [Group; 2],
    next_run: u64,
    /// The count of the last reach a program was told.
    last_reach: u64,
    audit: Arc<Audit>,
}

impl Manager {
    /// Takes the data folder and answers on its socket. Fails with
    /// [`io::ErrorKind::AddrInUse`] while another manager has the folder,
    /// which is left as it is.
    pub fn new(settings: &Settings) -> io::Result<Self> {
        for (what, path) in [("Node", &settings.node), ("the core", &settings.core)] {
            if !path.is_file() {
                return Err(io::Error::new(
                    io::ErrorKind::NotFound,
                    format!("{what} isn't at {}", path.display()),
                ));
            }
        }
        let folders = Folders::create(&settings.data)?;
        let path = folders.manager_socket();
        let listener = Listener::bind(&path).map_err(|error| {
            if error.kind() != io::ErrorKind::AddrInUse {
                return error;
            }
            io::Error::new(
                error.kind(),
                format!("another Sanctum runs on {}", folders.root().display()),
            )
        })?;
        let (sender, events) = mpsc::channel();
        let audit = Arc::new(Audit::open(folders.audit())?);
        let host_id = state::host_id(&folders.state_file())?;
        let discovery = discovery::begin(settings, &folders.state_file(), &host_id)?;
        let packages = match &settings.apps {
            Some(built) => packages::lay_out(built, &folders.packages())?,
            None => Packages::new(),
        };
        let handle = Handle(sender.clone(), Arc::clone(&audit));
        let facts = Facts {
            authority: Authority::open(folders.root(), &host_id, Now::read())?,
            host_id,
            started: Instant::now(),
            starts: Starts {
                handle,
                packages,
                data: folders.apps(),
                sockets: folders.sockets(),
                manager: state::random_id()?,
                is_home: settings.is_home,
                turns: Turns::default(),
                told: Mutex::default(),
            },
            audit: Arc::clone(&audit),
            claimed: Claimed::new(folders.state_file()),
            discovery: discovery.clone(),
        };
        let timing = settings.timing;
        let kept = |name, program| {
            Kept::new(
                name,
                program,
                timing.first_wait,
                timing.longest_wait,
                timing.settled,
            )
        };
        let group = |priority, name, file: &str| {
            let mut program = passed_on(Program::new(&settings.box_program))
                .ends_with_input()
                .current_dir(folders.root());
            if priority == Priority::Background {
                program = program.background();
            }
            let log = Log::open(folders.logs().join(file))?;
            Ok::<_, io::Error>(Group::new(priority, kept(name, program), log))
        };
        let groups = [
            group(Priority::High, "the apps' program", "apps.log")?,
            group(
                Priority::Background,
                "the background apps' program",
                "background.log",
            )?,
        ];
        let core_log = Log::open(folders.logs().join("core.log"))?;
        let server = server::serve(
            listener,
            &path,
            Arc::new(move |request: &_| api::answer(&facts, request)),
        )?;
        say!("answering the core at {}", path.display());
        say!("logs are in {}", folders.logs().display());
        Ok(Self {
            server,
            discovery,
            sender,
            events,
            timing,
            core: kept("the core", core_program(settings, &folders)),
            core_log,
            core_input: None,
            groups,
            next_run: 0,
            last_reach: 0,
            audit,
        })
    }

    /// Asks this manager for things while it runs.
    pub fn handle(&self) -> Handle {
        Handle(self.sender.clone(), Arc::clone(&self.audit))
    }

    /// Runs the core and the groups until asked to stop, telling `apps` what
    /// happens to the apps.
    pub fn run(mut self, mut apps: impl FnMut(AppEvent)) {
        loop {
            self.start_due();
            let next = [&self.core]
                .into_iter()
                .chain(self.groups.iter().map(|group| &group.program))
                .filter_map(Kept::due)
                .min();
            let event = match next {
                Some(at) => self
                    .events
                    .recv_timeout(at.saturating_duration_since(Instant::now())),
                None => self
                    .events
                    .recv()
                    .map_err(|_| RecvTimeoutError::Disconnected),
            };
            match event {
                Ok(Event::Stop) => break,
                Ok(event) => self.take(event, &mut apps),
                Err(RecvTimeoutError::Timeout) => {}
                // The manager holds a sender itself.
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        self.stop(&mut apps);
    }

    /// Starts what isn't running and is due.
    fn start_due(&mut self) {
        let events = self.sender.clone();
        let ended = |which| {
            let events = events.clone();
            // Held by the thread that watches the program.
            let vital = Vital;
            move |serial, ending| {
                let _vital = vital;
                let _ = events.send(Event::Ended(which, serial, ending));
            }
        };
        if let Some(pipes) = self.core.start_if_due(ended(Which::Core)) {
            self.core_input = pipes.stdin;
            self.core_log.follow(pipes.stdout);
            self.core_log.follow(pipes.stderr);
        }
        for group in &mut self.groups {
            if group.program.due().is_none_or(|due| due > Instant::now()) {
                continue;
            }
            let priority = group.priority;
            let (output_done, output_closed) = mpsc::channel::<()>();
            let events = self.sender.clone();
            let ended = ended(Which::Group(priority));
            if let Some(pipes) = group.program.start_if_due(move |serial, ending| {
                // All messages sent by the reader precede the exit event.
                // A child holding stdout open cannot delay a restart forever.
                let _ = output_closed.recv_timeout(LAST_OUTPUT);
                ended(serial, ending);
            }) {
                let serial = pipes.serial;
                let tell = move |said| {
                    let _ = events.send(Event::Said(priority, serial, said));
                };
                let Err(error) = group.listen(pipes, tell, output_done) else {
                    continue;
                };
                // Left running, it would take apps nobody hears of.
                say!("can't talk to {}: {error}; ending it", group.program.name);
                group.program.end();
            }
        }
    }

    fn take(&mut self, event: Event, apps: &mut impl FnMut(AppEvent)) {
        match event {
            Event::Stop => {}
            Event::Ended(Which::Core, serial, ending) => {
                if self.core.ended(serial, ending) {
                    self.core_input = None;
                }
            }
            Event::Ended(Which::Group(priority), serial, ending) => {
                let group = self.group(priority);
                if group.program.ended(serial, ending) {
                    let reason = format!("{} ended ({})", group.program.name, how(ending));
                    group.gone(&reason, apps);
                }
            }
            Event::Said(priority, serial, said) => {
                let group = self.group(priority);
                if group.program.is_current(serial) {
                    // Its place in the queue is free again.
                    if let Some(news) = &group.news {
                        let _ = news.try_recv();
                    }
                    group.said(said, apps);
                }
            }
            Event::Start(start, keep, answer) => {
                self.next_run += 1;
                self.last_reach += 1;
                let (run, count) = (self.next_run, self.last_reach);
                // A changed priority must stop the old run before moving groups.
                let elsewhere = self.groups.iter().any(|group| {
                    group.priority != start.0 && group.state(&start.1.id) == State::Running
                });
                if elsewhere {
                    let _ = answer.try_send(Err(Refused::Runs));
                    return;
                }
                for group in &mut self.groups {
                    if group.priority != start.0 {
                        group.forget(&start.1.id);
                    }
                }
                self.group(start.0).start(*start, keep, run, count, answer);
            }
            Event::Reach(id, run, policy, reach, answer) => {
                self.last_reach += 1;
                let count = self.last_reach;
                let mut groups = self.groups.iter_mut();
                let policy = |group: &mut Group| {
                    group.reach(&id, run, policy.clone(), reach.clone(), count, &answer)
                };
                if !groups.any(policy) {
                    let _ = answer.try_send(Err(Refused::Over));
                }
            }
            Event::StopApp(id, within, answer) => {
                let mut groups = self.groups.iter_mut();
                if !groups.any(|group| group.stop(&id, within, &answer)) {
                    let _ = answer.try_send(());
                }
            }
            Event::Stuck(id) => {
                let runs = |group: &&Group| group.state(&id) == State::Running;
                if let Some(group) = self.groups.iter().find(runs) {
                    say!("{} doesn't end {id}; ending it", group.program.name);
                    group.program.end();
                }
            }
            Event::Forget(id) => self.groups.iter_mut().for_each(|group| group.forget(&id)),
            Event::AskState(id, answer) => {
                let states = self.groups.iter().map(|group| group.state(&id));
                let known = states.into_iter().find(|state| *state != State::Unknown);
                let _ = answer.try_send(known.unwrap_or(State::Unknown));
            }
            Event::AskUsage(id, answer) => {
                self.groups
                    .iter_mut()
                    .any(|group| group.ask_usage(&id, &answer));
            }
        }
    }

    fn group(&mut self, priority: Priority) -> &mut Group {
        &mut self.groups[match priority {
            Priority::High => 0,
            Priority::Background => 1,
        }]
    }

    /// Ends the core first, which stops its apps itself, then the groups, and
    /// then stops answering.
    fn stop(mut self, apps: &mut impl FnMut(AppEvent)) {
        say!("stopping");
        // Whoever waits for an answer hears that none comes.
        drop(std::mem::replace(&mut self.events, mpsc::channel().1));
        // No more news is taken, so no reader may wait to queue it: a program
        // whose output isn't read can't end by itself.
        for group in &mut self.groups {
            group.news = None;
        }
        self.core_input = None;
        self.core.finish(Instant::now() + self.timing.core_grace);
        // Its last lines say how stopping went.
        self.core_log.drain(Instant::now() + LAST_OUTPUT);
        // Takes the announcement back, and answers what waits.
        if let Some(discovery) = &self.discovery {
            discovery.stop();
        }
        for group in &mut self.groups {
            group.input = None;
        }
        let deadline = Instant::now() + self.timing.group_grace;
        for group in &mut self.groups {
            group.program.finish(deadline);
            group.log.drain(Instant::now() + LAST_OUTPUT);
            group.gone("Sanctum stopped", apps);
        }
        self.server.close();
        say!("stopped");
    }
}

fn passed_on(program: Program) -> Program {
    PASSED_ON
        .iter()
        .filter_map(|name| Some((name, std::env::var_os(name)?)))
        .fold(program, |program, (name, value)| program.env(name, value))
}

fn core_program(settings: &Settings, folders: &Folders) -> Program {
    let mut program = passed_on(Program::new(&settings.node))
        // Halves the memory an idle core holds.
        .arg("--max-semi-space-size=2")
        .arg(&settings.core)
        .input()
        .current_dir(folders.root())
        .env("NODE_ENV", "production")
        .env("CORE_DATA_DIR", folders.core())
        .env("CORE_PACKAGES_DIR", folders.packages())
        .env("CORE_APP_SOCKETS_DIR", folders.sockets())
        .env(
            "CORE_MANAGER_SOCKET",
            socket::address(folders.manager_socket()),
        )
        // The origin the desktop app loads the client from.
        .env("CORE_ALLOWED_ORIGINS", "app://sanctum")
        .env("CORE_STOPS_WITH_INPUT", "true");
    for (name, value) in core_options(settings) {
        program = program.env(name, value);
    }
    program
}

/// What the core is told of how it serves.
fn core_options(settings: &Settings) -> Vec<(&'static str, String)> {
    let is_alone = settings.this_computer_only || settings.plain_http;
    let host = if is_alone { "127.0.0.1" } else { "0.0.0.0" };
    let mut options = vec![("CORE_HOST", host.into())];
    if let Some(kit) = settings.kit.as_ref().and_then(|kit| kit.to_str()) {
        options.push(("CORE_KIT_DIR", kit.into()));
    }
    if let Some(port) = settings.port {
        options.push(("CORE_PORT", port.to_string()));
    }
    if let Some(port) = settings.speaker_port {
        options.push(("CORE_SPEAKER_PORT", port.to_string()));
    }
    if settings.plain_http {
        options.push(("CORE_PLAIN_HTTP", "true".into()));
    }
    options
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Of a manager that runs nothing.
    fn settings(data: PathBuf) -> Settings {
        let this = std::env::current_exe().unwrap();
        Settings {
            data,
            node: this.clone(),
            core: this.clone(),
            box_program: this,
            apps: None,
            kit: None,
            is_home: crate::reach::is_home,
            port: None,
            speaker_port: None,
            plain_http: false,
            this_computer_only: true,
            network: None,
            timing: Timing::default(),
        }
    }

    #[test]
    fn the_core_serves_the_home_network_unless_told_otherwise_and_only_over_https() {
        for (plain_http, this_computer_only, told) in [
            (false, false, &[("CORE_HOST", "0.0.0.0")][..]),
            (false, true, &[("CORE_HOST", "127.0.0.1")][..]),
            (
                true,
                false,
                &[("CORE_HOST", "127.0.0.1"), ("CORE_PLAIN_HTTP", "true")][..],
            ),
        ] {
            let options = core_options(&Settings {
                plain_http,
                this_computer_only,
                ..settings(PathBuf::new())
            });

            let options: Vec<_> = options
                .iter()
                .map(|(name, value)| (*name, &**value))
                .collect();
            assert_eq!(options, told);
        }
    }
}
