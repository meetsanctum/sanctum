//! The manager at work: it starts the core and the two programs apps run in,
//! starts them again when they end, and ends them when it is asked to stop.
//! One thread takes everything that happens in turn, but for what goes into
//! the logs.
//!
//! Its queue has no limit, so that neither a [`Handle`] nor a program's watcher
//! ever waits. A group's program writes as fast as it likes, though, so its
//! news has a few places in that queue and no more.

use std::collections::{BTreeMap, HashSet};
use std::io;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, SyncSender};
use std::time::{Duration, Instant};

use sanctum_platform::program::{Ending, Program};
use sanctum_platform::socket::{self, Listener};

use crate::api::{self, Facts};
use crate::apps::{Asked, Kept as KeptData, Used};
use crate::audit::{Audit, Entry};
use crate::certificate::{Authority, Now};
use crate::discovery::{self, Claimed, Discovery, Network};
use crate::folders::Folders;
use crate::groups::{App, AppEvent, Command, Input, Priority, Said, harmless, logged, written};
use crate::keep::{Kept, Pipes, how};
use crate::logs::Log;
use crate::server::{self, Server};
use crate::threads::Vital;
use crate::{say, state};

/// The variables a program needs to find the temporary folder, passed on as
/// this program has them.
const PASSED_ON: [&str; 3] = ["TMPDIR", "TEMP", "TMP"];

/// How long to wait, once a program has ended, for the rest of its output.
const LAST_OUTPUT: Duration = Duration::from_secs(1);

/// How many pieces of news from a group's program may wait in the queue. While
/// they do, no more of its output is read, and the pipe holds it back.
const WAITING_NEWS: usize = 64;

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
    Start(Priority, App),
    StopApp(String, Duration),
    AskUsage(String, SyncSender<Used>),
    Hold(String, SyncSender<Result<(), KeptData>>),
    LetGo(String),
}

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

    /// Runs an app in one of the groups.
    pub fn start_app(&self, group: Priority, app: App) {
        let _ = self.0.send(Event::Start(group, app));
    }

    /// Stops an app, which has `within` to end by itself.
    pub fn stop_app(&self, id: impl Into<String>, within: Duration) {
        let _ = self.0.send(Event::StopApp(id.into(), within));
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

    /// Keeps an app that isn't running from starting, until what this returns
    /// is dropped.
    pub(crate) fn hold(&self, id: &str) -> Result<Held, KeptData> {
        let (answer, heard) = mpsc::sync_channel(1);
        let _ = self.0.send(Event::Hold(id.into(), answer));
        heard.recv().unwrap_or(Err(KeptData::Busy))?;
        Ok(Held(self.clone(), id.into()))
    }
}

#[cfg(test)]
impl Handle {
    /// Of a manager that has gone.
    pub(crate) fn to_nobody(audit: Arc<Audit>) -> Self {
        Self(mpsc::channel().0, audit)
    }
}

/// An app that can't start.
pub(crate) struct Held(Handle, String);

impl Drop for Held {
    fn drop(&mut self) {
        let _ = self.0.0.send(Event::LetGo(std::mem::take(&mut self.1)));
    }
}

/// A group's program and the apps in it.
struct Group {
    priority: Priority,
    program: Kept,
    log: Log,
    input: Option<Input>,
    /// The places the program's news takes in the queue. Dropping this lets
    /// its reader go on, and drop what it would have queued.
    news: Option<Receiver<()>>,
    apps: BTreeMap<String, u64>,
    asked: Asked,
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
    /// The apps that can't start for now.
    held: HashSet<String>,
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
        let facts = Facts {
            authority: Authority::open(folders.root(), &host_id, Now::read())?,
            host_id,
            started: Instant::now(),
            apps: folders.apps(),
            handle: Handle(sender.clone(), Arc::clone(&audit)),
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
            Ok::<_, io::Error>(Group {
                priority,
                program: kept(name, program),
                log: Log::open(folders.logs().join(file))?,
                input: None,
                news: None,
                apps: BTreeMap::new(),
                asked: Asked::default(),
            })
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
            held: HashSet::new(),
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
            let ended = ended(Which::Group(priority));
            if let Some(pipes) = group.program.start_if_due(move |serial, ending| {
                // All messages sent by the reader precede the exit event.
                // A child holding stdout open cannot delay a restart forever.
                let _ = output_closed.recv_timeout(LAST_OUTPUT);
                ended(serial, ending);
            }) && let Err(error) = group.listen(pipes, self.sender.clone(), output_done)
            {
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
            Event::Start(_, App { id, .. }) if self.held.contains(&id) => apps(AppEvent::Ended {
                id,
                code: None,
                reason: "its data is being deleted".into(),
            }),
            Event::Start(priority, app) => {
                self.next_run += 1;
                let run = self.next_run;
                let group = self.group(priority);
                let id = app.id.clone();
                match &group.input {
                    Some(input) => {
                        input.send(&Command::Start(app));
                        group.apps.entry(id).or_insert(run);
                    }
                    None => apps(AppEvent::Ended {
                        id,
                        code: None,
                        reason: format!("{} isn't running", group.program.name),
                    }),
                }
            }
            Event::StopApp(id, within) => {
                let group = self
                    .groups
                    .iter()
                    .find(|group| group.apps.contains_key(&id));
                match group.and_then(|group| group.input.as_ref()) {
                    Some(input) => input.send(&Command::Stop {
                        id,
                        within_ms: within.as_millis().try_into().unwrap_or(u64::MAX),
                    }),
                    None => apps(AppEvent::Ended {
                        id,
                        code: None,
                        reason: "it isn't running".into(),
                    }),
                }
            }
            Event::AskUsage(id, answer) => {
                let group = self
                    .groups
                    .iter_mut()
                    .find(|group| group.apps.contains_key(&id));
                if let Some(group) = group
                    && let Some(input) = &group.input
                {
                    input.send(&Command::Usage { id: id.clone() });
                    group.asked.add(id, answer);
                }
            }
            Event::Hold(id, answer) => {
                let runs = self.groups.iter().any(|group| group.apps.contains_key(&id));
                let _ = answer.send(if runs {
                    Err(KeptData::Running)
                } else if self.held.insert(id) {
                    Ok(())
                } else {
                    Err(KeptData::Busy)
                });
            }
            Event::LetGo(id) => {
                self.held.remove(&id);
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

impl Group {
    /// Takes the pipes of the program just started.
    fn listen(
        &mut self,
        pipes: Pipes,
        events: Sender<Event>,
        output_done: Sender<()>,
    ) -> io::Result<()> {
        self.log.follow(pipes.stderr);
        self.input = pipes.stdin.map(Input::new).transpose()?;
        let (places, news): (SyncSender<()>, _) = mpsc::sync_channel(WAITING_NEWS);
        self.news = Some(news);
        let (priority, serial, log) = (self.priority, pipes.serial, &self.log);
        log.read_whole(pipes.stdout, move |log, line| {
            // Dropped only after the reader has forwarded its last message.
            let _output_done = &output_done;
            match serde_json::from_slice::<Said>(line) {
                // Written here: however much apps log, none of it waits in
                // memory.
                Ok(Said::Log { id, line }) => log.line(logged(&id, &line).as_bytes()),
                Ok(said) => {
                    // Waits while the queue has no place for it.
                    if places.send(()).is_ok() {
                        let _ = events.send(Event::Said(priority, serial, said));
                    }
                }
                // Kept with what else it writes.
                Err(_) => log.line(line),
            }
        })
    }

    /// Takes in news of an app, which counts only for one that is in this
    /// program.
    fn said(&mut self, said: Said, apps: &mut impl FnMut(AppEvent)) {
        match said {
            Said::Started { id } if self.apps.contains_key(&id) => apps(AppEvent::Started { id }),
            Said::Ended { id, code, reason } if self.apps.remove(&id).is_some() => {
                self.asked.forget(&id);
                let reason = harmless(&id, &reason);
                apps(AppEvent::Ended { id, code, reason });
            }
            Said::Usage { id, mut used } if self.apps.contains_key(&id) => {
                used.run = self.apps[&id];
                self.asked.answer(&id, used);
            }
            Said::Started { id } | Said::Ended { id, .. } | Said::Usage { id, .. } => {
                let id = written(&id);
                let left_out = format!("left out news of {id}, which isn't in this program");
                self.log.line(left_out.as_bytes());
            }
            // Written by the reader, as it arrived.
            Said::Log { .. } => {}
        }
    }

    /// The program is gone, and every app in it with it.
    fn gone(&mut self, reason: &str, apps: &mut impl FnMut(AppEvent)) {
        self.input = None;
        self.news = None;
        self.asked.clear();
        for (id, _) in std::mem::take(&mut self.apps) {
            apps(AppEvent::Ended {
                id,
                code: None,
                reason: reason.into(),
            });
        }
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

    #[test]
    fn an_app_cannot_start_while_its_data_is_being_deleted() {
        let data = std::env::temp_dir().join(format!("sm-held-{}", std::process::id()));
        let mut manager = Manager::new(&settings(data.clone())).unwrap();
        let start = || {
            let app = App {
                id: "sanctum.example".into(),
                package: String::new(),
                core: String::new(),
                memory_mb: 64,
            };
            Event::Start(Priority::High, app)
        };
        let hold = |manager: &mut Manager| {
            let (answer, heard) = mpsc::sync_channel(1);
            manager.take(Event::Hold("sanctum.example".into(), answer), &mut |_| {});
            heard.recv().unwrap()
        };
        let why = |manager: &mut Manager| {
            let mut ended = String::new();
            manager.take(start(), &mut |event| match event {
                AppEvent::Ended { reason, .. } => ended = reason,
                AppEvent::Started { .. } => {}
            });
            ended
        };

        assert!(hold(&mut manager).is_ok());
        assert_eq!(why(&mut manager), "its data is being deleted");
        assert!(matches!(hold(&mut manager), Err(KeptData::Busy)));
        manager.take(Event::LetGo("sanctum.example".into()), &mut |_| {});
        // Its program isn't up in this test, which is the next thing to say.
        assert_eq!(why(&mut manager), "the apps' program isn't running");

        manager.server.close();
        std::fs::remove_dir_all(data).unwrap();
    }
}
