//! Programs started with their descendants: they end together, and end when
//! the program that started them does, however it ends.
//!
//! A program that ends itself when its standard input closes needs no guard
//! for that: the system closes the pipe however the program that started it
//! ends ([`Program::ends_with_input`]).
//!
//! What can escape on macOS and Linux: a descendant that leaves its process
//! group (a daemon, or Node's `detached`), and everything a program started if
//! its guard is killed and then this program dies.

use std::ffi::OsString;
use std::io;
use std::path::PathBuf;
use std::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use crate::sys;

/// A program to start.
pub struct Program {
    path: PathBuf,
    args: Vec<OsString>,
    env: Vec<(OsString, OsString)>,
    folder: Option<PathBuf>,
    input: Input,
    background: bool,
}

/// What a program finds on its standard input.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Input {
    Nothing,
    /// A pipe.
    Pipe,
    /// A pipe whose end it takes as its own.
    Ending,
}

/// A program that has started. Read both outputs to their ends: a program
/// whose output nobody reads stops when the pipe is full.
pub struct Started {
    /// The program, to wait for or stop.
    pub running: Running,
    /// Its standard input, if it was given a pipe. Dropping it closes it.
    pub stdin: Option<ChildStdin>,
    /// What it and its descendants write to standard output.
    pub stdout: ChildStdout,
    /// What it and its descendants write to standard error.
    pub stderr: ChildStderr,
}

/// How a program ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ending {
    /// It exited with this code.
    Code(i32),
    /// A signal of this number ended it (macOS and Linux).
    Signal(i32),
    /// The system could not say.
    Unknown,
}

impl Program {
    /// The program at `path`, with no arguments and an empty environment.
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self {
            path: path.into(),
            args: Vec::new(),
            env: Vec::new(),
            folder: None,
            input: Input::Nothing,
            background: false,
        }
    }

    /// Adds an argument.
    pub fn arg(mut self, arg: impl Into<OsString>) -> Self {
        self.args.push(arg.into());
        self
    }

    /// Adds a variable to the program's environment, which holds nothing
    /// else. Windows programs can't run without `SystemRoot`, so there it is
    /// passed on unless set here.
    pub fn env(mut self, name: impl Into<OsString>, value: impl Into<OsString>) -> Self {
        self.env.push((name.into(), value.into()));
        self
    }

    /// The folder the program starts in, rather than this program's.
    pub fn current_dir(mut self, folder: impl Into<PathBuf>) -> Self {
        self.folder = Some(folder.into());
        self
    }

    /// Gives the program a pipe on its standard input: [`Started::stdin`].
    pub fn input(mut self) -> Self {
        self.input = Input::Pipe;
        self
    }

    /// Gives the program a pipe on its standard input and trusts it to end,
    /// with all it started, once that closes. It then has no guard: dropping
    /// [`Started::stdin`] is how it is asked to stop, and [`Running::stop`]
    /// only waits before ending it by force.
    pub fn ends_with_input(mut self) -> Self {
        self.input = Input::Ending;
        self
    }

    /// Gives the program and what it starts a lower priority than other
    /// programs'.
    pub fn background(mut self) -> Self {
        self.background = true;
        self
    }

    /// Starts the program, with nothing on its standard input unless asked
    /// for.
    pub fn start(&self) -> io::Result<Started> {
        self.start_watched(|_| {})
    }

    /// Starts the program and calls `ended` once it has ended, on the thread
    /// that watches it, so that hearing of it costs no thread of its own.
    pub fn start_watched(
        &self,
        ended: impl FnOnce(Ending) + Send + 'static,
    ) -> io::Result<Started> {
        let mut command = Command::new(&self.path);
        command
            .args(&self.args)
            .env_clear()
            .envs(self.env.iter().map(|(name, value)| (name, value)))
            .stdin(match self.input {
                Input::Nothing => Stdio::null(),
                Input::Pipe | Input::Ending => Stdio::piped(),
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(folder) = &self.folder {
            command.current_dir(folder);
        }
        let how = sys::program::How {
            guarded: self.input != Input::Ending,
            background: self.background,
        };
        let (tree, mut child) = sys::program::spawn(command, how)?;
        let stdin = child.stdin.take();
        let (stdout, stderr) = (child.stdout.take(), child.stderr.take());
        let running = Running {
            id: child.id(),
            shared: Arc::new(Shared {
                state: Mutex::new(State {
                    tree: Some(tree),
                    ending: None,
                }),
                ended: Condvar::new(),
            }),
        };
        let pending = PendingChild {
            child: Some(child),
            shared: Arc::clone(&running.shared),
        };
        thread::Builder::new()
            .name("program".into())
            .spawn(move || ended(pending.watch()))?;
        Ok(Started {
            running,
            stdin,
            stdout: stdout.expect("standard output is piped"),
            stderr: stderr.expect("standard error is piped"),
        })
    }
}

/// Reaps the child if its watcher cannot start and the closure is dropped.
struct PendingChild {
    child: Option<Child>,
    shared: Arc<Shared>,
}

impl PendingChild {
    fn watch(mut self) -> Ending {
        let child = self.child.take().expect("the watcher has not started");
        watch(child, &self.shared)
    }
}

impl Drop for PendingChild {
    fn drop(&mut self) {
        if let Some(mut child) = self.child.take() {
            self.shared.lock().tree = None;
            let _ = child.wait();
        }
    }
}

/// A started program. Dropping it ends the program and its descendants at
/// once.
pub struct Running {
    id: u32,
    shared: Arc<Shared>,
}

struct Shared {
    state: Mutex<State>,
    ended: Condvar,
}

struct State {
    /// Until the program has ended.
    tree: Option<sys::program::Tree>,
    ending: Option<Ending>,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Running {
    /// The program's process id.
    pub fn id(&self) -> u32 {
        self.id
    }

    /// Waits for the program to end. Its descendants are ended with it.
    pub fn wait(&self) -> Ending {
        let mut state = self.shared.lock();
        loop {
            if let Some(ending) = state.ending {
                return ending;
            }
            state = self
                .shared
                .ended
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
    }

    /// Waits at most `timeout` for the program to end.
    pub fn wait_timeout(&self, timeout: Duration) -> Option<Ending> {
        let state = self.shared.lock();
        let (state, _) = self
            .shared
            .ended
            .wait_timeout_while(state, timeout, |state| state.ending.is_none())
            .unwrap_or_else(PoisonError::into_inner);
        state.ending
    }

    /// Asks the program to stop: `SIGTERM` to it and its descendants on macOS
    /// and Linux, `CTRL_BREAK` on Windows, which reaches it only when this
    /// program has a console. One that [ends with its
    /// input](Program::ends_with_input) is not signalled: close its input
    /// first. Whatever is still running after `grace` is ended.
    pub fn stop(&self, grace: Duration) -> Ending {
        if let Some(tree) = &self.shared.lock().tree {
            tree.ask();
        }
        if let Some(ending) = self.wait_timeout(grace) {
            return ending;
        }
        self.end();
        self.wait()
    }

    /// Ends the program and its descendants at once.
    pub fn end(&self) {
        if let Some(tree) = &self.shared.lock().tree {
            tree.kill();
        }
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.end();
    }
}

fn watch(mut child: Child, shared: &Shared) -> Ending {
    sys::program::await_exit(&mut child);
    let mut state = shared.lock();
    // Ends what the program left running.
    state.tree = None;
    let ending = match child.wait() {
        Ok(status) => sys::program::ending(status),
        Err(_) => Ending::Unknown,
    };
    state.ending = Some(ending);
    shared.ended.notify_all();
    ending
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn dropping_an_unstarted_watcher_ends_and_reaps_its_child() {
        let mut command = Command::new("/bin/sh");
        command.args(["-c", "exec sleep 60"]);
        let how = sys::program::How {
            guarded: true,
            background: false,
        };
        let (tree, child) = sys::program::spawn(command, how).unwrap();
        let id = child.id() as libc::pid_t;
        let shared = Arc::new(Shared {
            state: Mutex::new(State {
                tree: Some(tree),
                ending: None,
            }),
            ended: Condvar::new(),
        });
        let pending = PendingChild {
            child: Some(child),
            shared: Arc::clone(&shared),
        };

        // A failed thread spawn drops its closure without calling it.
        let watcher = move || {
            pending.watch();
        };
        drop(watcher);

        assert!(shared.lock().tree.is_none());
        let mut status = 0;
        // SAFETY: waitpid writes only to the local status and does not block.
        assert_eq!(unsafe { libc::waitpid(id, &mut status, libc::WNOHANG) }, -1);
        assert_eq!(
            io::Error::last_os_error().raw_os_error(),
            Some(libc::ECHILD)
        );
    }
}
