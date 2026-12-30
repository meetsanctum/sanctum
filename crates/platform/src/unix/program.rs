//! Each program joins the process group of a small guard, a shell that waits
//! for its standard input to close. Only this process holds the other end, so
//! the system closes it however this process ends, and the guard then ends the
//! group. Neither system does that for a program's descendants by itself. A
//! program that ends with its own input leads a group of its own instead.
//!
//! macOS can miss a process that is being forked as its group is signalled, so
//! there a group is signalled until nobody else is left in it.

use std::io::{self, Read};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::{Mutex, PoisonError};
#[cfg(target_os = "macos")]
use std::thread;
#[cfg(target_os = "macos")]
use std::time::{Duration, Instant};

use crate::program::Ending;

/// How much nicer than usual a background program is, from -20 to 19.
const BACKGROUND_NICENESS: libc::c_int = 10;

/// What a program is started with beyond its command.
pub struct How {
    pub guarded: bool,
    pub background: bool,
}

/// Ignores what asks a group to stop, says it is ready, waits, ends the group.
#[cfg(not(target_os = "macos"))]
const GUARD: &str = "trap '' HUP INT QUIT TERM; echo; read -r _; kill -s KILL 0";
/// Ignores what asks a group to stop, says it is ready, waits, ends the group:
/// first the others, for as long as `pkill`, which leaves out the shell running
/// it, finds any, and at most twenty times.
#[cfg(target_os = "macos")]
const GUARD: &str = "trap '' HUP INT QUIT TERM; echo; read -r _; n=0; \
    while [ $n -lt 20 ] && /usr/bin/pkill -KILL -g $$; do n=$((n+1)); done; kill -s KILL 0";

/// How long at most to go on signalling a group that doesn't end.
#[cfg(target_os = "macos")]
const LINGERING: Duration = Duration::from_secs(1);

/// macOS marks a new pipe close-on-exec only after making it, so a program
/// started meanwhile on another thread could hold a guard's pipe open.
static SPAWNING: Mutex<()> = Mutex::new(());

/// Leads the group. Its id names the group and stays taken until it is reaped
/// here, so a signal to the group reaches nothing else.
struct Guard(Child);

impl Guard {
    fn start() -> io::Result<Self> {
        let mut guard = Self(
            Command::new("/bin/sh")
                .args(["-c", GUARD])
                .env_clear()
                .current_dir("/")
                .process_group(0)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()?,
        );
        // Until it has said so, being asked to stop would end it.
        let ready = guard.0.stdout.take().expect("standard output is piped");
        { ready }.read_exact(&mut [0])?;
        Ok(guard)
    }

    fn group(&self) -> libc::pid_t {
        self.0.id() as libc::pid_t
    }

    fn signal(&self, signal: libc::c_int) {
        // SAFETY: kill takes no pointers; a negative id names the group.
        unsafe { libc::kill(-self.group(), signal) };
    }
}

impl Drop for Guard {
    fn drop(&mut self) {
        self.signal(libc::SIGKILL);
        let _ = self.0.wait();
    }
}

/// A program and its descendants. Dropping it ends them.
pub struct Tree {
    /// None for a program that ends with its input, which leads its group.
    guard: Option<Guard>,
    /// Not reaped while the tree exists, so still the program's.
    program: libc::pid_t,
}

impl Tree {
    pub fn ask(&self) {
        if let Some(guard) = &self.guard {
            guard.signal(libc::SIGTERM);
        }
    }

    pub fn kill(&self) {
        match &self.guard {
            Some(guard) => guard.signal(libc::SIGKILL),
            // SAFETY: kill takes no pointers. The program leads the group and
            // is not reaped, so the id is still its own.
            None => unsafe {
                libc::kill(-self.program, libc::SIGKILL);
            },
        }
        // In case the program left the group.
        // SAFETY: kill takes no pointers, and the id is still the program's.
        unsafe { libc::kill(self.program, libc::SIGKILL) };
        #[cfg(target_os = "macos")]
        kill_the_rest(self.guard.as_ref().map_or(self.program, Guard::group));
    }
}

/// Signals `group` until there is nothing left in it to take the signal: macOS
/// refuses one for a group of zombies alone. The group's leader must not have
/// been reaped, which keeps its id from being another's.
#[cfg(target_os = "macos")]
fn kill_the_rest(group: libc::pid_t) {
    let deadline = Instant::now() + LINGERING;
    // SAFETY: kill takes no pointers; a negative id names the group.
    while unsafe { libc::kill(-group, libc::SIGKILL) } == 0 && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(1));
    }
}

impl Drop for Tree {
    fn drop(&mut self) {
        self.kill();
    }
}

pub fn spawn(mut command: Command, how: How) -> io::Result<(Tree, Child)> {
    if how.background {
        // In the new process, before the program: its threads and its
        // children start with the priority they find.
        // SAFETY: setpriority takes no pointers and may be called between
        // fork and exec.
        unsafe {
            command.pre_exec(|| {
                libc::setpriority(libc::PRIO_PROCESS, 0, BACKGROUND_NICENESS);
                Ok(())
            });
        }
    }
    let _spawning = SPAWNING.lock().unwrap_or_else(PoisonError::into_inner);
    // Before the program, so there is no moment at which it has no guard.
    let guard = how.guarded.then(Guard::start).transpose()?;
    // Group 0 is a new one that the program leads.
    let group = guard.as_ref().map_or(0, Guard::group);
    let child = command.process_group(group).spawn()?;
    let program = child.id() as libc::pid_t;
    Ok((Tree { guard, program }, child))
}

/// Waits for the program to exit without reaping it, so its id stays its own
/// until the rest of its tree is ended.
pub fn await_exit(child: &mut Child) {
    loop {
        // SAFETY: an all-zero siginfo_t is a valid value for waitid to fill.
        let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
        // SAFETY: `info` outlives the call, which writes only to it.
        let result = unsafe {
            libc::waitid(
                libc::P_PID,
                child.id() as libc::id_t,
                &mut info,
                libc::WEXITED | libc::WNOWAIT,
            )
        };
        if result == 0 || io::Error::last_os_error().kind() != io::ErrorKind::Interrupted {
            return;
        }
    }
}

pub fn ending(status: ExitStatus) -> Ending {
    match (status.code(), status.signal()) {
        (Some(code), _) => Ending::Code(code),
        (None, Some(signal)) => Ending::Signal(signal),
        (None, None) => Ending::Unknown,
    }
}
