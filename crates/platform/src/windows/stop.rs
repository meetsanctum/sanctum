//! The system calls the handler on a thread of its own.

use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex, PoisonError};

use windows_sys::Win32::System::Console::{CTRL_BREAK_EVENT, CTRL_C_EVENT, SetConsoleCtrlHandler};

use super::check;

static LISTENING: AtomicBool = AtomicBool::new(false);
/// How many requests have come.
static ASKED: (Mutex<u64>, Condvar) = (Mutex::new(0), Condvar::new());

unsafe extern "system" fn asked(event: u32) -> i32 {
    if event != CTRL_C_EVENT && event != CTRL_BREAK_EVENT {
        return 0;
    }
    *ASKED.0.lock().unwrap_or_else(PoisonError::into_inner) += 1;
    ASKED.1.notify_all();
    1
}

/// How many requests have been waited for.
pub struct Requests(u64);

impl Requests {
    pub fn wait(&mut self) -> io::Result<()> {
        let count = ASKED.0.lock().unwrap_or_else(PoisonError::into_inner);
        let _count = ASKED
            .1
            .wait_while(count, |count| *count <= self.0)
            .unwrap_or_else(PoisonError::into_inner);
        self.0 += 1;
        Ok(())
    }
}

pub fn listen() -> io::Result<Requests> {
    if LISTENING.swap(true, Ordering::SeqCst) {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    // SAFETY: the handler lives as long as the program.
    check(unsafe { SetConsoleCtrlHandler(Some(asked), 1) })?;
    // A program started in a group of its own ignores Ctrl-C until it says
    // otherwise.
    // SAFETY: no handler; 0 restores the usual handling of Ctrl-C.
    check(unsafe { SetConsoleCtrlHandler(None, 0) })?;
    Ok(Requests(0))
}
