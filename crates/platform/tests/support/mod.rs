//! A helper program that is the test binary itself, run as its `helper` test
//! with a role in its environment.

// Each test binary uses a part of this.
#![allow(dead_code)]

use std::env;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::Duration;

use sanctum_platform::program::{Program, Started};
use sanctum_platform::socket::{Listener, Stream};
use sanctum_platform::stop;

/// How long anything that should happen at once may take.
pub const SOON: Duration = Duration::from_secs(10);

/// A folder of its own, removed when dropped. Short, as socket paths must be.
pub struct Folder(pub PathBuf);

impl Folder {
    pub fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let next = NEXT.fetch_add(1, Ordering::Relaxed);
        let path = env::temp_dir().join(format!("sp{}-{next}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        Self(path)
    }

    pub fn join(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

const HELPER: [&str; 4] = ["support::helper", "--exact", "--nocapture", "--quiet"];

/// The helper in `role`, to start through the library.
pub fn program(role: &str, socket: &Path) -> Program {
    HELPER
        .iter()
        .fold(Program::new(env::current_exe().unwrap()), |program, arg| {
            program.arg(arg)
        })
        .env("HELPER_ROLE", role)
        .env("HELPER_SOCKET", socket)
}

/// The helper in `role`, started by std, so that it can be killed outright.
pub fn command(role: &str, socket: &Path) -> Command {
    let mut command = Command::new(env::current_exe().unwrap());
    command
        .args(HELPER)
        .env("HELPER_ROLE", role)
        .env("HELPER_SOCKET", socket)
        .stdin(Stdio::null())
        .stdout(Stdio::piped());
    command
}

/// A helper killed with its test.
pub struct Killed(pub Child);

impl Drop for Killed {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// A shell that says `forking` and has several more, each forking one `sleep`
/// after another without pause: for long enough to be ended while they do, and
/// no more, should anything of them be left.
#[cfg(unix)]
pub fn forker(first: &str) -> Program {
    let forks = "i=0; while [ $i -lt 50 ]; do /bin/sleep 10 & i=$((i+1)); done; wait";
    Program::new("/bin/sh").arg("-c").arg(format!(
        "{first}echo; echo forking; for n in 1 2 3 4; do ({forks}) & done; wait"
    ))
}

/// Reads a forker's output to the line it starts forking with.
#[cfg(unix)]
pub fn wait_for_forking(output: &mut impl BufRead) {
    let mut line = String::new();
    while line != "forking\n" {
        line.clear();
        assert!(
            output.read_line(&mut line).unwrap() > 0,
            "it forked nothing"
        );
    }
}

/// Where helpers report, and hold a connection open for as long as they live.
pub struct Reports {
    pub socket: PathBuf,
    accepted: Receiver<(String, Stream)>,
}

impl Reports {
    pub fn new(folder: &Folder) -> Self {
        let socket = folder.join("r");
        let listener = Listener::bind(&socket).unwrap();
        let (sender, accepted) = mpsc::channel();
        thread::spawn(move || {
            while let Ok(mut stream) = listener.accept() {
                if sender.send((read_role(&mut stream), stream)).is_err() {
                    break;
                }
            }
        });
        Self { socket, accepted }
    }

    /// The connections of the helpers named, once they have all reported.
    pub fn from<const N: usize>(&self, roles: [&str; N]) -> [Stream; N] {
        let mut found: [Option<Stream>; N] = std::array::from_fn(|_| None);
        while found.iter().any(Option::is_none) {
            let (role, stream) = self
                .accepted
                .recv_timeout(SOON)
                .expect("a helper didn't report");
            let index = roles
                .iter()
                .position(|expected| *expected == role)
                .expect("role");
            found[index] = Some(stream);
        }
        found.map(Option::unwrap)
    }
}

/// The line a helper reports its role in, read a byte at a time: what the
/// helper writes after it stays on the connection.
fn read_role(stream: &mut Stream) -> String {
    let mut role = Vec::new();
    let mut byte = [0];
    loop {
        stream.read_exact(&mut byte).unwrap();
        if byte == *b"\n" {
            return String::from_utf8(role).unwrap();
        }
        role.push(byte[0]);
    }
}

/// Fails unless everything holding the other end is gone within `limit`: the
/// system closes a process's connections and pipes when it ends.
pub fn assert_gone(mut other: impl Read + Send + 'static, limit: Duration) {
    let (sender, closed) = mpsc::channel();
    thread::spawn(move || {
        let mut rest = Vec::new();
        let _ = other.read_to_end(&mut rest);
        let _ = sender.send(());
    });
    closed
        .recv_timeout(limit)
        .expect("a process is still alive");
}

/// Starts `program`. Its outputs stay open with what this returns; a helper
/// writes too little to fill a pipe.
pub fn start(program: Program) -> Started {
    program.start().unwrap()
}

#[test]
fn helper() {
    let Ok(role) = env::var("HELPER_ROLE") else {
        return;
    };
    let socket = PathBuf::from(env::var_os("HELPER_SOCKET").unwrap());
    match role.as_str() {
        // Exits once its input has ended, as told.
        "reader" => {
            let _connection = report(&socket, &role);
            std::io::stdin().read_to_end(&mut Vec::new()).unwrap();
            std::process::exit(0);
        }
        "asked" => {
            let mut requests = stop::listen().unwrap();
            let _connection = report(&socket, &role);
            requests.wait().unwrap();
            std::process::exit(7);
        }
        "priority" => {
            println!("\npriority {}", priority());
            std::process::exit(0);
        }
        "owner" => {
            let _reader = start(program("reader", &socket).ends_with_input());
            report(&socket, &role);
            forever();
        }
        "input-parent" => {
            let mut tree = start(program("input-child", &socket).input());
            tree.stdin
                .take()
                .unwrap()
                .write_all(b"piped input")
                .unwrap();
            report(&socket, &role);
            forever();
        }
        "input-child" => {
            let mut input = Vec::new();
            std::io::stdin().read_to_end(&mut input).unwrap();
            let mut connection = report(&socket, &role);
            connection.write_all(&input).unwrap();
            // EOF on standard input does not end this program.
            connection.read_exact(&mut [0]).unwrap();
            std::process::exit(0);
        }
        "parent" => {
            let ignore = env::var("HELPER_PASS").unwrap();
            let _tree = start(program("child", &socket).env("HELPER_IGNORE", ignore));
            report(&socket, &role);
            forever();
        }
        "child" => {
            ignore_stop_if_told(&role);
            let mut connection = report(&socket, &role);
            let _grandchild = Killed(
                command("grandchild", &socket)
                    .stdout(Stdio::null())
                    .spawn()
                    .unwrap(),
            );
            // A byte from the test says to exit, leaving the grandchild.
            connection.read_exact(&mut [0]).unwrap();
            std::process::exit(0);
        }
        "grandchild" => {
            ignore_stop_if_told(&role);
            let _connection = report(&socket, &role);
            forever();
        }
        #[cfg(unix)]
        "forking-owner" => {
            // The program, and all it forks, holds the pipe the test reads.
            // SAFETY: dup2 takes no pointers.
            unsafe { libc::dup2(1, 9) };
            let _forker = start(forker("exec >&9; "));
            forever();
        }
        "listener" => {
            let listener = Listener::bind(&socket).unwrap();
            println!("\nlistening");
            let mut connections = Vec::new();
            while let Ok(stream) = listener.accept() {
                connections.push(stream);
            }
        }
        "printer" => {
            for (name, value) in env::vars() {
                println!("\nenv {name}={value}");
            }
            println!("\nfolder {}", env::current_dir().unwrap().display());
            eprintln!("to standard error");
            std::process::exit(3);
        }
        other => panic!("no role {other}"),
    }
}

/// The scheduling priority of this process, as the system counts it.
fn priority() -> i64 {
    #[cfg(unix)]
    // SAFETY: getpriority takes no pointers.
    return i64::from(unsafe { libc::getpriority(libc::PRIO_PROCESS, 0) });
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetPriorityClass};
        // SAFETY: the process's own pseudo handle.
        i64::from(unsafe { GetPriorityClass(GetCurrentProcess()) })
    }
}

/// Connects to the test and says who this is.
fn report(socket: &Path, role: &str) -> Stream {
    let mut stream = Stream::connect(socket).unwrap();
    writeln!(stream, "{role}").unwrap();
    stream
}

fn forever() -> ! {
    loop {
        thread::park();
    }
}

/// Ignores the request to stop, for the roles `HELPER_IGNORE` names.
fn ignore_stop_if_told(role: &str) {
    let ignored = env::var("HELPER_IGNORE").unwrap_or_default();
    if !ignored.split(',').any(|name| name == role) {
        return;
    }
    #[cfg(unix)]
    // SAFETY: ignoring a signal installs no handler of ours.
    unsafe {
        libc::signal(libc::SIGTERM, libc::SIG_IGN);
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Console::SetConsoleCtrlHandler;
        unsafe extern "system" fn handled(_event: u32) -> i32 {
            1
        }
        // SAFETY: the handler touches nothing and lives as long as the process.
        unsafe { SetConsoleCtrlHandler(Some(handled), 1) };
    }
}

/// Waits for the line `expected` from a helper started by std.
pub fn wait_for_line(child: &mut Child, expected: &str) {
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    assert!(
        lines.any(|line| line.unwrap() == expected),
        "the helper ended without saying {expected}"
    );
    // Kept open: the helper's test harness writes as it ends.
    thread::spawn(move || lines.for_each(drop));
}
