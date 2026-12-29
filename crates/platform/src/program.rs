//! Programs started with their descendants: they end together, and end when
//! the program that started them does, however it ends.
//!
//! What can escape on macOS and Linux: a descendant that leaves its process
//! group (a daemon, or Node's `detached`), and everything a program started if
//! its guard is killed and then this program dies.

use std::ffi::OsString;
use std::io;
use std::path::PathBuf;
use std::process::{Child, ChildStderr, ChildStdout, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use crate::sys;

/// A program to start.
pub struct Program {
    path: PathBuf,
    args: Vec<OsString>,
    env: Vec<(OsString, OsString)>,
}

/// A program that has started. Read both outputs to their ends: a program
/// whose output nobody reads stops when the pipe is full.
pub struct Started {
    /// The program, to wait for or stop.
    pub running: Running,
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

    /// Starts the program, with nothing on its standard input.
    pub fn start(&self) -> io::Result<Started> {
        let mut command = Command::new(&self.path);
        command
            .args(&self.args)
            .env_clear()
            .envs(self.env.iter().map(|(name, value)| (name, value)))
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let (tree, mut child) = sys::program::spawn(command)?;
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
            .spawn(move || pending.watch())?;
        Ok(Started {
            running,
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
    fn watch(mut self) {
        let child = self.child.take().expect("the watcher has not started");
        watch(child, &self.shared);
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
    /// program has a console. Whatever is still running after `grace` is
    /// ended.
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

    fn end(&self) {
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

fn watch(mut child: Child, shared: &Shared) {
    sys::program::await_exit(&mut child);
    let mut state = shared.lock();
    // Ends what the program left running.
    state.tree = None;
    state.ending = Some(match child.wait() {
        Ok(status) => sys::program::ending(status),
        Err(_) => Ending::Unknown,
    });
    shared.ended.notify_all();
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn dropping_an_unstarted_watcher_ends_and_reaps_its_child() {
        let mut command = Command::new("/bin/sh");
        command.args(["-c", "exec sleep 60"]);
        let (tree, child) = sys::program::spawn(command).unwrap();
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
        let watcher = move || pending.watch();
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
