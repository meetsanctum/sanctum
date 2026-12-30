//! The signal handler writes a byte to a pipe: it may do little else.

use std::io::{self, PipeReader, Read};
use std::os::fd::{AsRawFd, IntoRawFd};
use std::sync::atomic::{AtomicI32, Ordering};

/// The pipe's writing end, which stays open for as long as the program runs.
static WAKE: AtomicI32 = AtomicI32::new(-1);

extern "C" fn asked(_: libc::c_int) {
    // The handler interrupts a thread that may be about to read its last
    // error, which a write that fails would replace.
    // SAFETY: the pointer is this thread's errno, and write, which reads one
    // byte of a constant, may be called in a signal handler.
    unsafe {
        let errno = errno();
        let kept = *errno;
        libc::write(WAKE.load(Ordering::Relaxed), [0u8].as_ptr().cast(), 1);
        *errno = kept;
    }
}

/// Where this thread's last error is kept.
fn errno() -> *mut libc::c_int {
    #[cfg(target_os = "macos")]
    // SAFETY: takes no argument.
    return unsafe { libc::__error() };
    #[cfg(not(target_os = "macos"))]
    // SAFETY: takes no argument.
    return unsafe { libc::__errno_location() };
}

pub struct Requests(PipeReader);

impl Requests {
    pub fn wait(&mut self) -> io::Result<()> {
        self.0.read_exact(&mut [0])
    }
}

pub fn listen() -> io::Result<Requests> {
    let (reader, writer) = io::pipe()?;
    // A full pipe must not hold the handler.
    // SAFETY: the descriptor is the writer's, open while borrowed.
    if unsafe { libc::fcntl(writer.as_raw_fd(), libc::F_SETFL, libc::O_NONBLOCK) } != 0 {
        return Err(io::Error::last_os_error());
    }
    if WAKE
        .compare_exchange(-1, writer.as_raw_fd(), Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    let _ = writer.into_raw_fd();
    for signal in [libc::SIGTERM, libc::SIGINT] {
        // SAFETY: an all-zero sigaction is a valid value: no flags and an
        // empty mask.
        let mut action: libc::sigaction = unsafe { std::mem::zeroed() };
        action.sa_sigaction = asked as extern "C" fn(libc::c_int) as libc::sighandler_t;
        // Other threads' calls go on after a signal.
        action.sa_flags = libc::SA_RESTART;
        // SAFETY: `action` outlives the call, and the handler only writes.
        if unsafe { libc::sigaction(signal, &action, std::ptr::null_mut()) } != 0 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(Requests(reader))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_handler_leaves_the_interrupted_thread_its_last_error() {
        // Nothing listens, so the handler's write fails.
        // SAFETY: the pointer is this thread's errno.
        unsafe { *errno() = libc::EINTR };

        asked(libc::SIGTERM);

        assert_eq!(io::Error::last_os_error().raw_os_error(), Some(libc::EINTR));
    }
}
