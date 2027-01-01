use std::ffi::{CString, OsStr};
use std::fs::{File, OpenOptions};
use std::io;
use std::os::fd::{AsRawFd, FromRawFd};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

// Without `O_NONBLOCK`, opening a pipe would wait for its other end.
const FLAGS: libc::c_int = libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC;

pub fn open(path: &Path) -> io::Result<File> {
    OpenOptions::new().read(true).custom_flags(FLAGS).open(path)
}

pub fn open_in(folder: &File, name: &OsStr, _path: &Path) -> io::Result<File> {
    let name = CString::new(name.as_bytes())?;
    // SAFETY: an open folder and a zero-ended name that outlive the call.
    let opened = unsafe { libc::openat(folder.as_raw_fd(), name.as_ptr(), FLAGS | libc::O_RDONLY) };
    if opened < 0 {
        let error = io::Error::last_os_error();
        return Err(match error.raw_os_error() {
            Some(libc::ELOOP) => crate::no_links::is_a_link(),
            _ => error,
        });
    }
    // SAFETY: a new file that nothing else owns.
    Ok(unsafe { File::from_raw_fd(opened) })
}
