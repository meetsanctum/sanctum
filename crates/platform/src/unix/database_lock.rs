use std::fs::{File, TryLockError};

/// On Linux a file's two kinds of lock don't know of each other, and SQLite's
/// is the other one. This takes it as well: the 512 bytes from 1 GB on, where
/// SQLite marks who reads and who writes. As the open file's own lock, since
/// one of the process would go with any other handle on the file.
#[cfg(target_os = "linux")]
pub fn lock_for_sqlite(file: &File) -> Result<(), TryLockError> {
    use std::io::ErrorKind;

    lock_bytes(file, libc::F_OFD_SETLK).map_err(|error| match error.kind() {
        ErrorKind::WouldBlock | ErrorKind::PermissionDenied => TryLockError::WouldBlock,
        _ => TryLockError::Error(error),
    })
}

/// Asks for SQLite's bytes, all of them and for writing.
#[cfg(any(target_os = "linux", test))]
fn lock_bytes(file: &File, how: libc::c_int) -> std::io::Result<()> {
    use std::os::fd::AsRawFd;

    // SAFETY: a struct of numbers, for which zeroes are values.
    let mut lock: libc::flock = unsafe { std::mem::zeroed() };
    lock.l_type = libc::F_WRLCK as _;
    lock.l_whence = libc::SEEK_SET as _;
    lock.l_start = 0x4000_0000;
    lock.l_len = 512;
    // SAFETY: the file is open, and the pointer is to a lock of ours.
    if unsafe { libc::fcntl(file.as_raw_fd(), how, &lock) } != 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}

/// On macOS the two are one, so SQLite's would meet this program's own.
#[cfg(not(target_os = "linux"))]
pub fn lock_for_sqlite(_file: &File) -> Result<(), TryLockError> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::fs::OpenOptions;
    use std::time::{Duration, Instant};

    use super::*;
    use crate::database_lock::lock;

    #[test]
    fn a_database_is_one_handles_whoever_asks() {
        let path = std::env::temp_dir().join(format!("sanctum-lock-{}", std::process::id()));
        let open = || {
            let mut options = OpenOptions::new();
            options.read(true).write(true).create(true).truncate(false);
            options.open(&path).unwrap()
        };
        // As SQLite asks: for the process, on a handle of its own.
        let sqlite = |file: &File| lock_bytes(file, libc::F_SETLK);
        // A program that another test starts just then has a copy of our handle
        // for a moment, until it runs, and the lock with it.
        let in_time = |is_free: &dyn Fn() -> bool| {
            let since = Instant::now();
            while !is_free() {
                assert!(since.elapsed() < Duration::from_secs(10));
                std::thread::yield_now();
            }
        };

        let ours = open();
        lock(&ours).unwrap();
        assert!(matches!(lock(&open()), Err(TryLockError::WouldBlock)));
        // Closing that other handle took nothing from the first.
        assert!(sqlite(&open()).is_err());
        drop(ours);

        let theirs = open();
        in_time(&|| sqlite(&theirs).is_ok());
        assert!(matches!(lock(&open()), Err(TryLockError::WouldBlock)));
        drop(theirs);
        in_time(&|| lock(&open()).is_ok());
        std::fs::remove_file(&path).unwrap();
    }
}
