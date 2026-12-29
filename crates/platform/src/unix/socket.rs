use std::fs::{self, File, OpenOptions, Permissions, TryLockError};
use std::io::{self, PipeReader, PipeWriter, Read, Write};
use std::net::Shutdown;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{FileTypeExt, OpenOptionsExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// One handle on a connection.
pub struct Stream {
    socket: UnixStream,
    shared: Arc<Shared>,
    /// How long a read or write through this handle may take.
    limit: Option<Duration>,
}

/// What every handle on a connection shares. Shutting the socket down is not
/// enough to close it: macOS can leave a read that starts just then waiting
/// for good, and Linux goes on handing out what had arrived.
struct Shared {
    closed: AtomicBool,
    /// A pipe that `close` writes to and nobody reads, so that it stays
    /// readable: every wait for the socket waits for it too.
    wake: (PipeReader, PipeWriter),
}

impl Stream {
    fn new(socket: UnixStream) -> io::Result<Self> {
        // No read or write ever waits in the system: `ready` does the waiting,
        // which a time limit and `close` can end. Asking it of one call
        // (`MSG_DONTWAIT`) would not do, since macOS ignores that for a send.
        socket.set_nonblocking(true)?;
        let shared = Shared {
            closed: AtomicBool::new(false),
            wake: io::pipe()?,
        };
        Ok(Self {
            socket,
            shared: Arc::new(shared),
            limit: None,
        })
    }

    pub fn try_clone(&self) -> io::Result<Self> {
        Ok(Self {
            socket: self.socket.try_clone()?,
            shared: Arc::clone(&self.shared),
            limit: self.limit,
        })
    }

    pub fn is_closed(&self) -> bool {
        self.shared.closed.load(Ordering::SeqCst)
    }

    pub fn close(&self) -> io::Result<()> {
        if !self.shared.closed.swap(true, Ordering::SeqCst) {
            (&self.shared.wake.1).write_all(&[0])?;
        }
        match self.socket.shutdown(Shutdown::Both) {
            // The other end has gone, or this was closed before.
            Err(error) if error.kind() == io::ErrorKind::NotConnected => Ok(()),
            done => done,
        }
    }

    fn deadline(&self) -> Option<Instant> {
        self.limit.map(|limit| Instant::now() + limit)
    }

    /// Waits until the socket is ready for `events`: `false` once closed.
    fn ready(&self, events: libc::c_short, deadline: Option<Instant>) -> io::Result<bool> {
        let waiting = |fd, events| libc::pollfd {
            fd,
            events,
            revents: 0,
        };
        let mut on = [
            waiting(self.socket.as_raw_fd(), events),
            waiting(self.shared.wake.0.as_raw_fd(), libc::POLLIN),
        ];
        loop {
            let millis = deadline.map_or(-1, |deadline| {
                let left = deadline.saturating_duration_since(Instant::now());
                libc::c_int::try_from(left.as_micros().div_ceil(1000)).unwrap_or(libc::c_int::MAX)
            });
            // SAFETY: two entries, of descriptors open while `self` is.
            match unsafe { libc::poll(on.as_mut_ptr(), 2, millis) } {
                0 => return Err(io::ErrorKind::TimedOut.into()),
                -1 => {
                    let error = io::Error::last_os_error();
                    if error.kind() != io::ErrorKind::Interrupted {
                        return Err(error);
                    }
                }
                _ => return Ok(on[1].revents == 0),
            }
        }
    }
}

/// Nothing to move after all: another handle was quicker, or a signal came.
fn again(error: &io::Error) -> bool {
    matches!(
        error.kind(),
        io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted
    )
}

impl Read for Stream {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let deadline = self.deadline();
        while self.ready(libc::POLLIN, deadline)? {
            let read = (&self.socket).read(buffer);
            if !read.as_ref().is_err_and(again) {
                return read;
            }
        }
        Ok(0)
    }
}

impl Write for Stream {
    /// Takes the whole buffer, waiting for room, as far as the limit and
    /// `close` let it.
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        if buffer.is_empty() {
            return Ok(0);
        }
        let deadline = self.deadline();
        let mut sent = 0;
        let cut_short = loop {
            match self.ready(libc::POLLOUT, deadline) {
                Ok(true) => {}
                Ok(false) => break io::ErrorKind::BrokenPipe.into(),
                Err(error) => break error,
            }
            match (&self.socket).write(&buffer[sent..]) {
                Ok(taken) => sent += taken,
                Err(error) if again(&error) => {}
                Err(error) => break error,
            }
            if sent == buffer.len() {
                return Ok(sent);
            }
        };
        if sent > 0 { Ok(sent) } else { Err(cut_short) }
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

pub const LONGEST_PATH: Option<usize> = Some(103);

pub fn set_timeout(stream: &mut Stream, timeout: Option<Duration>) -> io::Result<()> {
    if timeout.is_some_and(|timeout| timeout.is_zero()) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    stream.limit = timeout;
    Ok(())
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
                return Stream::new(stream);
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
    Stream::new(stream)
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
