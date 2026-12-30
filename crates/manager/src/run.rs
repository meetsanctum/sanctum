//! The manager at work: it starts the core and the two programs apps run in,
//! starts them again when they end, and ends them when it is asked to stop.
//! One thread takes everything that happens in turn, but for what goes into
//! the logs.
//!
//! Its queue has no limit, so that neither a [`Handle`] nor a program's watcher
//! ever waits. A group's program writes as fast as it likes, though, so its
//! news has a few places in that queue and no more.

use std::collections::BTreeSet;
use std::io;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, SyncSender};
use std::time::{Duration, Instant};

use sanctum_platform::program::{Ending, Program};
use sanctum_platform::socket::{self, Listener};

use crate::api::{self, Facts};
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
    /// The core serves plain HTTP, to this computer alone, rather than wait for
    /// a certificate.
    pub plain_http: bool,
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
}

#[derive(Clone, Copy)]
enum Which {
    Core,
    Group(Priority),
}

/// Asks the manager for things, from any thread.
#[derive(Clone)]
pub struct Handle(Sender<Event>);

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
    apps: BTreeSet<String>,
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
}

impl Manager {
    /// Takes the data folder and answers on its socket. Fails with
    /// [`io::ErrorKind::AddrInUse`] while another manager has the folder,
    /// which is left as it is.
    pub fn new(settings: &Settings) -> io::Result<Self> {
        if !settings.plain_http {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "--plain-http is required: this manager serves no HTTPS certificates",
            ));
        }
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
        let host_id = state::host_id(&folders.state_file())?;
        let discovery = discovery::begin(settings, &folders.state_file(), &host_id)?;
        let facts = Facts {
            host_id,
            started: Instant::now(),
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
                apps: BTreeSet::new(),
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
        let (sender, events) = mpsc::channel();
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
        })
    }

    /// Asks this manager for things while it runs.
    pub fn handle(&self) -> Handle {
        Handle(self.sender.clone())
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
            Event::Start(priority, app) => {
                let group = self.group(priority);
                let id = app.id.clone();
                match &group.input {
                    Some(input) => {
                        input.send(&Command::Start(app));
                        group.apps.insert(id);
                    }
                    None => apps(AppEvent::Ended {
                        id,
                        code: None,
                        reason: format!("{} isn't running", group.program.name),
                    }),
                }
            }
            Event::StopApp(id, within) => {
                let group = self.groups.iter().find(|group| group.apps.contains(&id));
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
            Said::Started { id } if self.apps.contains(&id) => apps(AppEvent::Started { id }),
            Said::Ended { id, code, reason } if self.apps.remove(&id) => {
                let reason = harmless(&id, &reason);
                apps(AppEvent::Ended { id, code, reason });
            }
            Said::Started { id } | Said::Ended { id, .. } => {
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
        for id in std::mem::take(&mut self.apps) {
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
    if let Some(port) = settings.port {
        program = program.env("CORE_PORT", port.to_string());
    }
    if let Some(port) = settings.speaker_port {
        program = program.env("CORE_SPEAKER_PORT", port.to_string());
    }
    if settings.plain_http {
        program = program.env("CORE_PLAIN_HTTP", "true");
    }
    program
}
