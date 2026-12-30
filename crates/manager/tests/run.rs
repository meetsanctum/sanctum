//! The manager at work, with a stand-in in place of the core and of the
//! programs apps run in: they come back when they crash, end when asked, are
//! ended when they don't, and nothing outlives the manager.

use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::{Duration, Instant};

use sanctum_manager::{App, AppEvent, Handle, Manager, Priority, Settings, Timing};
use sanctum_platform::program::{Ending, Program};
use sanctum_platform::socket::{Listener, Stream};
use serde_json::Value;

#[path = "run/answers.rs"]
mod answers;
#[path = "run/discovery.rs"]
mod discovery;

/// How long anything that should happen at once may take.
const SOON: Duration = Duration::from_secs(10);

/// The stand-in, which cargo builds with the tests, beside the manager.
fn stand_in() -> PathBuf {
    let built = sanctum().parent().unwrap().join("examples");
    let path = built.join(format!("stand-in{}", std::env::consts::EXE_SUFFIX));
    assert!(path.is_file(), "no stand-in at {}", path.display());
    path
}

/// A folder of its own, removed when dropped. Short, as socket paths must be.
struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let next = NEXT.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("sm{}-{next}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        Self(path)
    }

    fn data(&self) -> PathBuf {
        self.0.join("d")
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// A process that reported: its connection stays open while it lives.
struct Reported {
    role: String,
    /// What it said before `ready`.
    said: Vec<String>,
    at: Instant,
    connection: BufReader<Stream>,
}

impl Reported {
    /// Fails unless the process is gone soon.
    fn assert_gone(mut self) {
        let (sender, closed) = mpsc::channel();
        thread::spawn(move || {
            let _ = self.connection.read_to_end(&mut Vec::new());
            let _ = sender.send(());
        });
        closed
            .recv_timeout(SOON)
            .unwrap_or_else(|_| panic!("a {} is still alive", self.role));
    }

    fn line(&self, starts: &str) -> Option<&str> {
        self.said.iter().find_map(|line| line.strip_prefix(starts))
    }
}

/// Where the stand-ins report.
struct Reports {
    socket: PathBuf,
    reported: Receiver<Reported>,
}

impl Reports {
    fn new(folder: &Folder) -> Self {
        let socket = folder.0.join("r");
        let listener = Listener::bind(&socket).unwrap();
        let (sender, reported) = mpsc::channel();
        thread::spawn(move || {
            while let Ok(stream) = listener.accept() {
                let at = Instant::now();
                let mut connection = BufReader::new(stream);
                let mut read = || {
                    let mut line = String::new();
                    connection.read_line(&mut line).unwrap();
                    line.trim().to_owned()
                };
                let role = read();
                // Only the core says more.
                let mut said = Vec::new();
                if role == "core" {
                    loop {
                        match read() {
                            line if line == "ready" || line.is_empty() => break,
                            line => said.push(line),
                        }
                    }
                }
                let reported = Reported {
                    role,
                    said,
                    at,
                    connection,
                };
                if sender.send(reported).is_err() {
                    break;
                }
            }
        });
        Self { socket, reported }
    }

    fn next(&self) -> Reported {
        self.reported.recv_timeout(SOON).expect("nothing reported")
    }

    /// The reports of these roles, in any order.
    fn all<const N: usize>(&self, roles: [&str; N]) -> [Reported; N] {
        let mut found: [Option<Reported>; N] = std::array::from_fn(|_| None);
        while found.iter().any(Option::is_none) {
            let next = self.next();
            let index = roles
                .iter()
                .enumerate()
                .position(|(index, role)| *role == next.role && found[index].is_none())
                .unwrap_or_else(|| panic!("an unexpected {}", next.role));
            found[index] = Some(next);
        }
        found.map(Option::unwrap)
    }
}

/// The settings of a manager whose core does what `behaviour` says, and whose
/// groups report as they start.
fn settings(folder: &Folder, reports: &Reports, behaviour: &str) -> Settings {
    let script = folder.0.join("core");
    let socket = reports.socket.display();
    std::fs::write(&script, format!("{socket}\n{behaviour}\n")).unwrap();
    std::fs::create_dir_all(folder.data()).unwrap();
    std::fs::write(folder.data().join("stand-in"), socket.to_string()).unwrap();
    Settings {
        data: folder.data(),
        node: stand_in(),
        core: script,
        box_program: stand_in(),
        port: Some(4555),
        speaker_port: Some(4556),
        plain_http: true,
        this_computer_only: true,
        // The home's network is left alone, but by the tests of it.
        network: None,
        timing: Timing {
            first_wait: Duration::from_millis(100),
            longest_wait: Duration::from_millis(800),
            settled: Duration::from_secs(60),
            core_grace: Duration::from_secs(1),
            group_grace: Duration::from_secs(1),
        },
    }
}

/// A manager running on a thread of its own.
struct Running {
    handle: Handle,
    apps: Receiver<AppEvent>,
    ended: Receiver<()>,
}

impl Running {
    fn start(settings: &Settings) -> Self {
        let manager = Manager::new(settings).unwrap();
        let handle = manager.handle();
        let (app, apps) = mpsc::channel();
        let (end, ended) = mpsc::channel();
        thread::spawn(move || {
            manager.run(|event| {
                let _ = app.send(event);
            });
            let _ = end.send(());
        });
        Self {
            handle,
            apps,
            ended,
        }
    }

    fn event(&self) -> AppEvent {
        self.apps.recv_timeout(SOON).expect("nothing happened")
    }

    /// Asks it to stop and waits until it has.
    fn stop(&self) {
        self.handle.stop();
        self.ended.recv_timeout(SOON).expect("it didn't stop");
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.handle.stop();
        let _ = self.ended.recv_timeout(SOON);
    }
}

fn app(id: &str, reports: &Reports) -> App {
    App {
        id: id.into(),
        package: "package".into(),
        core: reports.socket.display().to_string(),
        memory_mb: 64,
    }
}

fn started(id: &str) -> AppEvent {
    AppEvent::Started { id: id.into() }
}

/// Asks the manager as the core does: the status and body of its answer.
fn ask(data: &Path, method: &str, path: &str, body: &str) -> (u16, Value) {
    let mut socket = Stream::connect(data.join("manager.sock")).unwrap();
    socket.set_timeout(Some(SOON)).unwrap();
    let length = body.len();
    let request = format!("{method} {path} HTTP/1.1\r\nContent-Length: {length}\r\n\r\n{body}");
    socket.write_all(request.as_bytes()).unwrap();
    let mut answer = String::new();
    socket.read_to_string(&mut answer).unwrap();
    let (head, body) = answer.split_once("\r\n\r\n").unwrap();
    let body = serde_json::from_str(body).unwrap_or(Value::Null);
    (head[9..12].parse().unwrap(), body)
}

#[test]
fn the_core_and_both_groups_run_and_end_when_asked() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "wait");
    let manager = Running::start(&settings);

    let [core, first, second] = reports.all(["core", "group", "group"]);

    assert_eq!(core.line("argument "), Some("--max-semi-space-size=2"));
    // Its manager answered it.
    assert_eq!(core.line("health "), Some("200"));
    let data = |name: &str| folder.data().join(name).display().to_string();
    let env = |name: &str| core.line(&format!("env {name}=")).map(str::to_owned);
    assert_eq!(env("CORE_DATA_DIR"), Some(data("core")));
    assert_eq!(env("CORE_APP_SOCKETS_DIR"), Some(data("s")));
    assert_eq!(env("CORE_PORT"), Some("4555".into()));
    assert_eq!(env("CORE_SPEAKER_PORT"), Some("4556".into()));
    assert_eq!(env("CORE_PLAIN_HTTP"), Some("true".into()));
    assert_eq!(env("CORE_STOPS_WITH_INPUT"), Some("true".into()));
    // Only what it needs: nothing of the test's own.
    assert_eq!(env("CARGO_MANIFEST_DIR"), None);
    assert_eq!(env("PATH"), None);

    manager.stop();

    for process in [core, first, second] {
        process.assert_gone();
    }
    assert!(!folder.data().join("manager.sock").exists());
    let log = std::fs::read_to_string(folder.data().join("logs/core.log")).unwrap();
    for line in [
        "the stand-in core says this",
        "and warns of that",
        "its input closed",
    ] {
        assert!(log.contains(line), "{log}");
    }
}

#[test]
fn a_core_that_keeps_failing_comes_back_after_waits_that_grow() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = Running::start(&settings(&folder, &reports, "crash"));

    let starts: Vec<Instant> = std::iter::repeat_with(|| reports.next())
        .filter(|reported| reported.role == "core")
        .take(5)
        .map(|reported| reported.at)
        .collect();

    let waits: Vec<Duration> = starts.windows(2).map(|pair| pair[1] - pair[0]).collect();
    let at_least = [100, 200, 400, 800].map(Duration::from_millis);
    for (wait, least) in waits.iter().zip(at_least) {
        assert!(*wait >= least, "{waits:?}");
    }
    manager.stop();
}

#[test]
fn a_core_that_does_not_end_when_asked_is_ended() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "ignore");
    let manager = Running::start(&settings);
    let [core, _first, _second] = reports.all(["core", "group", "group"]);

    let asked = Instant::now();
    manager.stop();

    assert!(asked.elapsed() >= settings.timing.core_grace);
    core.assert_gone();
}

#[test]
fn apps_start_say_things_and_stop() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = Running::start(&settings(&folder, &reports, "wait"));
    let _running = reports.all(["core", "group", "group"]);

    manager
        .handle
        .start_app(Priority::High, app("one", &reports));
    assert_eq!(manager.event(), started("one"));
    let [_one] = reports.all(["one"]);
    manager.handle.stop_app("one", Duration::from_millis(1500));

    assert_eq!(
        manager.event(),
        AppEvent::Ended {
            id: "one".into(),
            code: Some(0),
            reason: "stopped within 1500".into()
        }
    );
    manager.handle.stop_app("one", SOON);
    assert_eq!(
        manager.event(),
        AppEvent::Ended {
            id: "one".into(),
            code: None,
            reason: "it isn't running".into()
        }
    );
    manager.stop();
    let log = std::fs::read_to_string(folder.data().join("logs/apps.log")).unwrap();
    assert!(log.contains("one: up\n"), "{log}");
    assert!(log.contains("not a message\n"), "{log}");
}

#[test]
fn what_an_app_writes_cannot_pass_for_another_or_reach_a_terminal_raw() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = Running::start(&settings(&folder, &reports, "wait"));
    let _running = reports.all(["core", "group", "group"]);

    manager
        .handle
        .start_app(Priority::High, app("forger", &reports));

    assert_eq!(manager.event(), started("forger"));
    assert_eq!(
        manager.event(),
        AppEvent::Ended {
            id: "forger".into(),
            code: Some(1),
            reason: "gone\nforger: sanctum: \\u{1b}[31mstopped".into()
        }
    );
    manager.stop();
    let log = std::fs::read_to_string(folder.data().join("logs/apps.log")).unwrap();
    assert!(
        log.contains("forger: boom\nforger: sanctum.other: forged\\u{1b}[2J\n"),
        "{log}"
    );
    assert!(!log.contains('\u{1b}'), "{log}");
    assert!(log.contains("a line over 64 KB was left out\n"), "{log}");
    assert!(log.contains("forger: after it\n"), "{log}");
    assert!(!log.contains("xxx"), "a part of the long line was written");
}

#[test]
fn a_group_is_not_believed_about_an_app_that_is_not_in_it() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = Running::start(&settings(&folder, &reports, "wait"));
    let _running = reports.all(["core", "group", "group"]);
    manager
        .handle
        .start_app(Priority::Background, app("victim", &reports));
    assert_eq!(manager.event(), started("victim"));
    let impostor = App {
        package: "victim".into(),
        ..app("impostor", &reports)
    };

    manager.handle.start_app(Priority::High, impostor);

    assert_eq!(manager.event(), started("impostor"));
    // What it said of the other came before it hears to stop.
    let within = Duration::from_secs(2);
    for id in ["impostor", "victim"] {
        manager.handle.stop_app(id, within);
        assert_eq!(
            manager.event(),
            AppEvent::Ended {
                id: id.into(),
                code: Some(0),
                reason: "stopped within 2000".into()
            }
        );
    }
}

#[test]
fn news_from_a_group_waits_in_its_pipe_and_a_stop_does_not_wait_behind_it() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let mut settings = settings(&folder, &reports, "wait");
    // Longer than the test waits: whatever doesn't end by itself fails it.
    settings.timing.core_grace = SOON * 3;
    settings.timing.group_grace = SOON * 3;
    let manager = Manager::new(&settings).unwrap();
    let handle = manager.handle();
    // The manager is busy with each piece of news until the test takes it.
    let (heard, apps) = mpsc::sync_channel(0);
    let (end, ended) = mpsc::channel();
    thread::spawn(move || {
        manager.run(|event| {
            let _ = heard.send(event);
        });
        let _ = end.send(());
    });
    let _running = reports.all(["core", "group", "group"]);
    handle.start_app(Priority::High, app("chatter", &reports));
    let [mut chatter] = reports.all(["chatter"]);
    assert_eq!(apps.recv_timeout(SOON), Ok(started("chatter")));

    let second = Some(Duration::from_secs(1));
    chatter.connection.get_mut().set_timeout(second).unwrap();
    let mut said = String::new();
    let waiting = chatter.connection.read_line(&mut said);
    assert!(waiting.is_err(), "all of it was taken: {said:?}");
    handle.stop();
    let before_the_end = apps.iter().count();

    assert!(before_the_end < 200, "{before_the_end} pieces of news");
    ended.recv_timeout(SOON).expect("it didn't stop");
    // Read to its end, and so ended by itself.
    chatter
        .connection
        .get_mut()
        .set_timeout(Some(SOON))
        .unwrap();
    chatter.connection.read_line(&mut said).unwrap();
    assert_eq!(said, "all taken\n");
}

#[test]
fn groups_that_write_without_end_do_not_hold_up_a_stop() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "wait");
    std::fs::write(folder.data().join("flood"), "").unwrap();
    let mut manager = arguments(&settings)
        .into_iter()
        .fold(Program::new(sanctum()), Program::arg)
        .start()
        .unwrap();
    let running = reports.all(["core", "group", "group"]);
    thread::sleep(Duration::from_secs(1));

    let asked = Instant::now();
    let ending = manager.running.stop(SOON);

    assert_eq!(ending, Ending::Code(0));
    // Well within the graces the program has by default.
    let took = asked.elapsed();
    assert!(took < Duration::from_secs(4), "{took:?}");
    let mut said = String::new();
    manager.stderr.read_to_string(&mut said).unwrap();
    assert!(!said.contains("didn't end when asked"), "{said}");
    for process in running {
        process.assert_gone();
    }
}

#[test]
fn every_app_of_a_group_that_crashes_is_said_to_have_ended_and_the_group_comes_back() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = Running::start(&settings(&folder, &reports, "wait"));
    let _running = reports.all(["core", "group", "group"]);
    let handle = &manager.handle;
    handle.start_app(Priority::Background, app("one", &reports));
    handle.start_app(Priority::Background, app("two", &reports));
    handle.start_app(Priority::High, app("other", &reports));
    let mut up: Vec<String> = (0..3).map(|_| format!("{:?}", manager.event())).collect();
    up.sort();
    assert_eq!(
        up,
        ["one", "other", "two"].map(|id| format!("{:?}", started(id)))
    );
    let apps = reports.all(["one", "two", "other"]);

    handle.start_app(Priority::Background, app("crash", &reports));

    let mut ended: Vec<String> = (0..3)
        .map(|_| match manager.event() {
            AppEvent::Ended { id, code, reason } => {
                if id == "crash" {
                    assert_eq!(code, Some(7));
                    assert_eq!(reason, "app finished");
                } else {
                    assert_eq!(code, None);
                    assert!(reason.contains("exit code 5"), "{reason}");
                }
                id
            }
            event => panic!("{event:?}"),
        })
        .collect();
    ended.sort();
    assert_eq!(ended, ["crash", "one", "two"]);
    let log = std::fs::read_to_string(folder.data().join("logs/background.log")).unwrap();
    for n in 0..512 {
        assert!(
            log.contains(&format!("crash: last {n}\n")),
            "missing line {n}"
        );
    }
    let [one, two, other] = apps;
    one.assert_gone();
    two.assert_gone();
    // The group's program starts again, without its apps; the other group and
    // its app went on.
    let [_group] = reports.all(["group"]);
    handle.stop_app("other", SOON);
    assert!(matches!(
        manager.event(),
        AppEvent::Ended { code: Some(0), .. }
    ));
    manager.stop();
    other.assert_gone();
}

#[test]
fn a_group_that_does_not_end_with_its_input_is_ended() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "wait");
    let manager = Running::start(&settings);
    let _running = reports.all(["core", "group", "group"]);
    manager
        .handle
        .start_app(Priority::High, app("hang", &reports));
    assert_eq!(manager.event(), started("hang"));
    let [hang] = reports.all(["hang"]);

    let asked = Instant::now();
    manager.stop();

    assert!(asked.elapsed() >= settings.timing.group_grace);
    hang.assert_gone();
}

/// The arguments of `sanctum run` for these settings.
fn arguments(settings: &Settings) -> Vec<std::ffi::OsString> {
    let mut arguments: Vec<std::ffi::OsString> = vec!["run".into()];
    // Each keeps the core to this computer.
    arguments.push(if settings.plain_http {
        "--plain-http".into()
    } else {
        "--this-computer-only".into()
    });
    // Run as a program, it would look for devices on the home's network.
    arguments.push("--no-discovery".into());
    for (name, path) in [
        ("--data", &settings.data),
        ("--node", &settings.node),
        ("--core", &settings.core),
        ("--box", &settings.box_program),
    ] {
        arguments.push(name.into());
        arguments.push(path.into());
    }
    arguments
}

fn sanctum() -> &'static Path {
    Path::new(env!("CARGO_BIN_EXE_sanctum"))
}

#[test]
fn the_core_serves_plain_http_only_where_the_command_line_says_so() {
    for (plain_http, told) in [(false, None), (true, Some("true"))] {
        let folder = Folder::new();
        let reports = Reports::new(&folder);
        let settings = Settings {
            plain_http,
            ..settings(&folder, &reports, "wait")
        };
        let manager = arguments(&settings)
            .into_iter()
            .fold(Program::new(sanctum()), Program::arg)
            .start()
            .unwrap();
        let [core, ..] = reports.all(["core", "group", "group"]);

        assert_eq!(core.line("env CORE_PLAIN_HTTP="), told);
        assert_eq!(core.line("env CORE_HOST="), Some("127.0.0.1"));
        assert_eq!(manager.running.stop(SOON), Ending::Code(0));
    }
}

#[test]
fn a_failed_log_open_leaves_the_folder_free_for_a_retry() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "wait");
    for name in ["apps.log", "background.log", "core.log"] {
        let path = folder.data().join("logs").join(name);
        if path.is_file() {
            std::fs::remove_file(&path).unwrap();
        }
        std::fs::create_dir_all(&path).unwrap();

        assert!(Manager::new(&settings).is_err());
        std::fs::remove_dir(&path).unwrap();
        let manager = Running::start(&settings);
        let _running = reports.all(["core", "group", "group"]);
        manager.stop();
        std::fs::remove_file(path).unwrap();
    }
}

/// `sanctum` started by std, so that it can be killed outright.
struct Killed(Child);

impl Drop for Killed {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[test]
fn killed_outright_it_leaves_nothing_running() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "ignore");
    let mut manager = Killed(
        Command::new(sanctum())
            .args(arguments(&settings))
            .stdin(Stdio::null())
            .spawn()
            .unwrap(),
    );
    let running = reports.all(["core", "group", "group"]);

    manager.0.kill().unwrap();

    for process in running {
        process.assert_gone();
    }
    // What it left behind doesn't keep the next from starting.
    let next = Running::start(&settings);
    let _running = reports.all(["core", "group", "group"]);
    next.stop();
}

#[test]
fn asked_by_the_system_it_ends_everything_and_succeeds() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "wait");
    let manager = arguments(&settings)
        .into_iter()
        .fold(Program::new(sanctum()), Program::arg)
        .start()
        .unwrap();
    let running = reports.all(["core", "group", "group"]);

    // SIGTERM, or Ctrl-Break on Windows.
    let ending = manager.running.stop(SOON);

    assert_eq!(ending, Ending::Code(0));
    for process in running {
        process.assert_gone();
    }
    // Everything the core said on its way out is in its log.
    let log = std::fs::read_to_string(folder.data().join("logs/core.log")).unwrap();
    assert!(log.contains("its input closed\n"), "{} bytes", log.len());
}

#[test]
fn it_stops_as_asked_when_nobody_reads_what_it_says_any_more() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "wait");
    let manager = arguments(&settings)
        .into_iter()
        .fold(Program::new(sanctum()), Program::arg)
        .start()
        .unwrap();
    let running = reports.all(["core", "group", "group"]);

    // As `tee` does when Ctrl-C ends it before the manager.
    drop(manager.stderr);
    let ending = manager.running.stop(SOON);

    assert_eq!(ending, Ending::Code(0));
    for process in running {
        process.assert_gone();
    }
    // The core was asked to stop, and had the time to.
    let log = std::fs::read_to_string(folder.data().join("logs/core.log")).unwrap();
    assert!(log.contains("its input closed\n"), "{} bytes", log.len());
}

#[test]
fn a_second_manager_on_the_folder_says_so_and_leaves_the_first_alone() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "wait");
    let first = Running::start(&settings);
    let [core, _one, _two] = reports.all(["core", "group", "group"]);

    let second = Command::new(sanctum())
        .args(arguments(&settings))
        .output()
        .unwrap();

    assert_eq!(second.status.code(), Some(1));
    let said = String::from_utf8_lossy(&second.stderr);
    assert!(said.contains("another Sanctum runs on"), "{said}");
    // The first still answers.
    let mut socket = Stream::connect(folder.data().join("manager.sock")).unwrap();
    std::io::Write::write_all(&mut socket, b"GET /api/health HTTP/1.1\r\n\r\n").unwrap();
    let mut answer = String::new();
    socket.read_to_string(&mut answer).unwrap();
    assert!(answer.starts_with("HTTP/1.1 200"), "{answer}");
    drop(core);
    first.stop();
}
