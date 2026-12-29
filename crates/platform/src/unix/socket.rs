use std::fs::{self, File, OpenOptions, Permissions, TryLockError};
use std::io;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{FileTypeExt, OpenOptionsExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub type Stream = UnixStream;

pub const LONGEST_PATH: Option<usize> = Some(103);

pub fn set_timeout(stream: &mut Stream, timeout: Option<Duration>) -> io::Result<()> {
    stream.set_read_timeout(timeout)?;
    stream.set_write_timeout(timeout)
}

pub fn address(path: &Path) -> PathBuf {
    path.to_owned()
}

pub struct Listener {
    listener: UnixListener,
    path: PathBuf,
    /// Held while listening. The system frees it however the process ends, so
    /// a socket whose lock is free was left behind.
    _lock: Lock,
}

struct Lock(File);

impl Drop for Lock {
    fn drop(&mut self) {
        // Closing would free it too, but not before a process being started on
        // another thread has let go of its copy of the file.
        let _ = self.0.unlock();
    }
}

impl Listener {
    pub fn bind(path: &Path) -> io::Result<Self> {
        let lock = lock(path)?;
        remove_stale(path)?;
        let listener = UnixListener::bind(path)?;
        fs::set_permissions(path, Permissions::from_mode(0o600))?;
        Ok(Self {
            listener,
            path: path.to_owned(),
            _lock: lock,
        })
    }

    pub fn accept(&self) -> io::Result<Stream> {
        loop {
            let (stream, _) = self.listener.accept()?;
            // The file's mode keeps others out; this also covers the moment
            // before the mode was set.
            if same_person(&stream)? {
                return Ok(stream);
            }
        }
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        // Still locked here, so this can't remove a successor's socket.
        let _ = fs::remove_file(&self.path);
    }
}

pub fn connect(path: &Path) -> io::Result<Stream> {
    let stream = UnixStream::connect(path)?;
    if !same_person(&stream)? {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "the socket belongs to someone else",
        ));
    }
    Ok(stream)
}

/// Takes the lock beside the socket, which stays on disk: removing it would
/// let two listeners lock two different files.
fn lock(path: &Path) -> io::Result<Lock> {
    let mut name = path.as_os_str().to_owned();
    name.push(".lock");
    let file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .mode(0o600)
        .open(name)?;
    match file.try_lock() {
        Ok(()) => Ok(Lock(file)),
        Err(TryLockError::WouldBlock) => Err(io::ErrorKind::AddrInUse.into()),
        Err(TryLockError::Error(error)) => Err(error),
    }
}

/// Removes a socket nothing listens on. Anything else at the path stays.
fn remove_stale(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
        Ok(found) if !found.file_type().is_socket() => Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            format!("{} is not a socket", path.display()),
        )),
        // A listener that takes no lock, such as another library's.
        Ok(_) => match UnixStream::connect(path) {
            Ok(_) => Err(io::ErrorKind::AddrInUse.into()),
            Err(error) if error.kind() == io::ErrorKind::ConnectionRefused => fs::remove_file(path),
            Err(error) => Err(error),
        },
    }
}

fn same_person(stream: &UnixStream) -> io::Result<bool> {
    // SAFETY: geteuid has no arguments and cannot fail.
    Ok(peer(stream)? == unsafe { libc::geteuid() })
}

#[cfg(target_os = "macos")]
fn peer(stream: &UnixStream) -> io::Result<libc::uid_t> {
    let (mut uid, mut gid) = (0, 0);
    // SAFETY: the descriptor is the stream's, open while borrowed, and both
    // pointers are to locals.
    if unsafe { libc::getpeereid(stream.as_raw_fd(), &mut uid, &mut gid) } != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(uid)
}

#[cfg(not(target_os = "macos"))]
fn peer(stream: &UnixStream) -> io::Result<libc::uid_t> {
    let mut peer = libc::ucred {
        pid: 0,
        uid: 0,
        gid: 0,
    };
    let mut length = size_of::<libc::ucred>() as libc::socklen_t;
    // SAFETY: the descriptor is the stream's, open while borrowed, and
    // `length` is the size of what `peer` points to.
    let result = unsafe {
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_PEERCRED,
            (&raw mut peer).cast(),
            &mut length,
        )
    };
    if result != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(peer.uid)
}
