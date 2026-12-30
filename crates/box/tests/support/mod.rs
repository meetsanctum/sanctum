//! Drives the program as the manager does, with an app per test and the test
//! as its core.

// Each test binary uses a part of this.
#![allow(dead_code)]

pub mod device;

use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use sanctum_platform::socket::{Listener, Stream};
use serde_json::{Value, json};

/// How long anything may take that isn't measured.
pub const SOON: Duration = Duration::from_secs(19);

const PROGRAM: &str = env!("CARGO_BIN_EXE_sanctum-box");

/// The app of a test that has one.
pub const APP: &str = "sanctum.example";

/// A folder of its own, removed when dropped. Short, as socket paths must be.
pub struct Folder(PathBuf);

impl Folder {
    pub fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let next = NEXT.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("sb{}-{next}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }

    pub fn join(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }

    /// An app's package with `bundle` as its code.
    pub fn package(&self, id: &str, bundle: &str) -> PathBuf {
        let package = self.join(id);
        fs::create_dir_all(package.join("dist")).unwrap();
        fs::write(package.join("dist/box.js"), bundle).unwrap();
        let manifest = json!({ "id": id, "version": "1.0.0" }).to_string();
        fs::write(package.join("sanctum-app.json"), manifest).unwrap();
        package
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// How a box ended.
#[derive(Debug, PartialEq)]
pub struct Ended {
    pub code: i64,
    pub reason: String,
}

pub struct Program {
    pub child: Child,
    pub folder: Folder,
    /// Of an app with a database, and what it may reach, if anything.
    pub memory_mb: u32,
    pub reach: Value,
    input: Option<ChildStdin>,
    reports: Receiver<Value>,
    /// The log lines passed over, with the app that logged each.
    pub logs: Vec<(String, String)>,
    /// Reports of other apps, met while waiting for one's.
    others: Vec<Value>,
}

impl Program {
    pub fn new() -> Self {
        Self::run(Command::new(PROGRAM))
    }

    /// One to which this computer's loopback address is a device's. Only
    /// `examples/devices-here.rs` has that rule, which cargo builds with the
    /// tests.
    pub fn with_devices_here() -> Self {
        Self::run(Command::new(Self::devices_here()))
    }

    /// The same, which the system lets have this many files open and no more,
    /// where a shell can say so.
    pub fn with_devices_here_and_files(most: usize) -> Self {
        let shell = Path::new("/bin/sh");
        if !shell.exists() {
            return Self::with_devices_here();
        }
        let mut command = Command::new(shell);
        let limited = format!("ulimit -n {most} && exec \"$0\"");
        command.args(["-c", &limited]).arg(Self::devices_here());
        Self::run(command)
    }

    fn devices_here() -> PathBuf {
        let built = Path::new(PROGRAM).parent().unwrap().join("examples");
        let name = format!("devices-here{}", std::env::consts::EXE_SUFFIX);
        let program = built.join(name);
        let missing = "run `cargo build -p sanctum-box --examples` first";
        assert!(program.is_file(), "{missing}");
        program
    }

    /// One the system lets have few files open at first, where a shell can say
    /// so.
    pub fn with_few_open_files() -> Self {
        let shell = Path::new("/bin/sh");
        if !shell.exists() {
            return Self::new();
        }
        let mut command = Command::new(shell);
        command.args(["-c", "ulimit -S -n 256 && exec \"$0\"", PROGRAM]);
        Self::run(command)
    }

    fn run(mut command: Command) -> Self {
        // One at a time: on macOS a program started meanwhile could hold this
        // one's input open, which then doesn't end when a test closes it.
        static STARTING: Mutex<()> = Mutex::new(());
        let starting = STARTING.lock().unwrap_or_else(PoisonError::into_inner);
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        drop(starting);
        let output = BufReader::new(child.stdout.take().unwrap());
        let (sender, reports) = mpsc::channel();
        thread::spawn(move || {
            for line in output.lines().map_while(Result::ok) {
                // The most the manager reads, with the end of the line.
                assert!(line.len() < 64 * 1024, "a line of {} bytes", line.len());
                let _ = sender.send(serde_json::from_str(&line).unwrap());
            }
        });
        Self {
            input: child.stdin.take(),
            child,
            folder: Folder::new(),
            memory_mb: 64,
            reach: Value::Null,
            reports,
            logs: Vec::new(),
            others: Vec::new(),
        }
    }

    /// A program that runs `bundle` as its one app.
    pub fn with(bundle: &str) -> Self {
        let mut program = Self::new();
        program.start(APP, bundle);
        program
    }

    pub fn say(&mut self, line: &str) {
        writeln!(self.input.as_mut().unwrap(), "{line}").unwrap();
    }

    pub fn close_input(&mut self) {
        self.input = None;
    }

    pub fn start(&mut self, id: &str, bundle: &str) {
        self.start_with(id, bundle, 64);
    }

    pub fn start_with(&mut self, id: &str, bundle: &str, memory_mb: u32) {
        let package = self.folder.package(id, bundle);
        self.start_package(id, &package, memory_mb);
    }

    pub fn start_package(&mut self, id: &str, package: &Path, memory_mb: u32) {
        let core = self.folder.join("core");
        let start = json!({ "id": id, "package": package, "core": core, "memoryMb": memory_mb });
        self.say(&json!({ "start": start }).to_string());
    }

    /// Starts an app that may reach these ports of this computer, and more
    /// addresses where given.
    pub fn start_reaching(&mut self, id: &str, bundle: &str, reach: &Value) {
        let package = self.folder.package(id, bundle);
        let core = self.folder.join("core");
        let start = json!({
            "id": id, "package": package, "core": core, "memoryMb": 64, "reach": reach,
        });
        self.say(&json!({ "start": start }).to_string());
    }

    /// Changes what an app may reach.
    pub fn reach(&mut self, id: &str, reach: &Value) {
        let mut order = reach.clone();
        order["id"] = id.into();
        self.say(&json!({ "reach": order }).to_string());
    }

    /// The count of the reach it reports next for this app.
    pub fn reaches(&mut self, id: &str) -> u64 {
        self.report("reaches", id)["count"].as_u64().unwrap()
    }

    /// Starts the one app with a database in the program's folder, which has
    /// these migrations, each with its statements.
    pub fn start_with_data(&mut self, bundle: &str, migrations: &[&str], data_mb: u32) {
        let package = self.folder.package(APP, bundle);
        write_migrations(&package.join("migrations"), migrations);
        let start = json!({ "id": APP, "package": package, "core": self.folder.join("core"),
            "memoryMb": self.memory_mb, "data": self.data(), "dataMb": data_mb,
            "reach": self.reach });
        self.say(&json!({ "start": start }).to_string());
    }

    pub fn data(&self) -> PathBuf {
        self.folder.join("data").join("app.db")
    }

    pub fn stop(&mut self, id: &str, within_ms: u32) {
        self.say(&json!({ "stop": { "id": id, "withinMs": within_ms } }).to_string());
    }

    /// The next report of this kind about this app.
    pub fn report(&mut self, kind: &str, id: &str) -> Value {
        let until = Instant::now() + SOON;
        let is_it = |report: &Value| report[kind]["id"] == id;
        if let Some(at) = self.others.iter().position(is_it) {
            return self.others.remove(at)[kind].take();
        }
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let mut report = match self.reports.recv_timeout(left) {
                Ok(report) => report,
                Err(RecvTimeoutError::Timeout) => {
                    panic!("no {kind} of {id}: {:?} {:?}", self.logs, self.others)
                }
                Err(RecvTimeoutError::Disconnected) => {
                    panic!("the program ended before {kind} of {id}: {:?}", self.logs)
                }
            };
            if let Some(log) = report.get("log") {
                let text = |name: &str| log[name].as_str().unwrap().to_owned();
                self.logs.push((text("id"), text("line")));
            }
            if is_it(&report) {
                return report[kind].take();
            }
            if report.get("log").is_none() {
                self.others.push(report);
            }
        }
    }

    /// Whether it has reported anything about this app that nobody waited for.
    pub fn has_said(&self, id: &str) -> bool {
        self.others.iter().any(|report| {
            let mut kinds = report.as_object().unwrap().values();
            kinds.any(|about| about["id"] == id)
        })
    }

    pub fn started(&mut self, id: &str) {
        self.report("started", id);
    }

    pub fn ended(&mut self, id: &str) -> Ended {
        let ended = self.report("ended", id);
        let reason = ended["reason"].as_str().unwrap().to_owned();
        // No bundle can make it look like the program's fault.
        let cause = if reason.ends_with(" MB of memory") {
            "memory"
        } else if reason.starts_with("Its program ") {
            "program"
        } else {
            "app"
        };
        assert_eq!(ended["cause"], cause, "{reason}");
        Ended {
            code: ended["code"].as_i64().unwrap(),
            reason,
        }
    }

    /// The next line this app logs, or logged before without being asked for.
    pub fn log(&mut self, id: &str) -> String {
        if let Some(at) = self.logs.iter().position(|(from, _)| from == id) {
            return self.logs.remove(at).1;
        }
        self.report("log", id);
        self.logs.pop().unwrap().1
    }

    /// What the app in `bundle` evaluates to: it says so in its log as JSON.
    pub fn answer(&mut self) -> Value {
        let line = self.log(APP);
        serde_json::from_str(&line).unwrap_or_else(|_| panic!("the app said: {line}"))
    }

    /// Waits for the program itself to end.
    pub fn exited(&mut self, limit: Duration) -> bool {
        let until = Instant::now() + limit;
        while Instant::now() < until {
            if self.child.try_wait().unwrap().is_some() {
                return true;
            }
            thread::sleep(Duration::from_millis(5));
        }
        false
    }
}

impl Drop for Program {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// A folder of migrations as Drizzle Kit writes one.
pub fn write_migrations(folder: &Path, migrations: &[&str]) {
    fs::create_dir_all(folder.join("meta")).unwrap();
    let tag = |index| format!("{index:04}_step");
    let entries: Vec<_> = (0..migrations.len())
        .map(|index| {
            json!({ "idx": index, "version": "6", "when": 1_790_000_000_000_u64 + index as u64,
                "tag": tag(index), "breakpoints": true })
        })
        .collect();
    let journal = json!({ "version": "7", "dialect": "sqlite", "entries": entries });
    fs::write(folder.join("meta/_journal.json"), journal.to_string()).unwrap();
    for (index, sql) in migrations.iter().enumerate() {
        fs::write(folder.join(tag(index) + ".sql"), sql).unwrap();
    }
}

/// The bytes of an app's memory and its milliseconds of a processor.
pub fn used(program: &mut Program, id: &str) -> (u64, u64) {
    program.say(&format!(r#"{{"usage":{{"id":"{id}"}}}}"#));
    let used = program.report("usage", id);
    (
        used["memoryBytes"].as_u64().unwrap(),
        used["processorMs"].as_u64().unwrap(),
    )
}

/// How an app with this bundle ends.
pub fn end_of(bundle: &str) -> Ended {
    Program::with(bundle).ended(APP)
}

/// What an expression evaluates to in a box, passed as JSON.
pub fn evaluate(code: &str) -> Value {
    Program::with(&format!(
        "const box = sanctumBox; box.listen(() => {{}});
         box.log(JSON.stringify((() => {{ {code} }})()));"
    ))
    .answer()
}

/// The core's end: connections to the socket the program was told of.
pub struct Core(Receiver<Stream>);

impl Core {
    pub fn listen(program: &Program) -> Self {
        let listener = Listener::bind(program.folder.join("core")).unwrap();
        let (sender, accepted) = mpsc::channel();
        thread::spawn(move || {
            while let Ok(stream) = listener.accept() {
                if sender.send(stream).is_err() {
                    break;
                }
            }
        });
        Self(accepted)
    }

    pub fn accept(&self) -> Stream {
        self.0.recv_timeout(SOON).expect("no connection")
    }
}

/// Reads exactly this much.
pub fn read(stream: &mut Stream, length: usize) -> Vec<u8> {
    let mut bytes = vec![0; length];
    stream.read_exact(&mut bytes).unwrap();
    bytes
}
