//! Local sockets between one person's programs: Unix sockets on macOS and
//! Linux, named pipes on Windows. Both ends refuse another person's.

use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::sys;

/// What a program that doesn't use this crate connects to for the socket at
/// `path`: the path itself on macOS and Linux, a pipe's name made from it on
/// Windows.
pub fn address(path: impl AsRef<Path>) -> PathBuf {
    sys::socket::address(path.as_ref())
}

/// The longest a socket's path may be, in bytes, where the system limits it:
/// macOS takes 103 and Linux 107, so both keep to 103.
pub fn longest_path() -> Option<usize> {
    sys::socket::LONGEST_PATH
}

/// Accepts connections at a path until it is dropped.
pub struct Listener(sys::socket::Listener);

impl Listener {
    /// Listens at `path`, which should be absolute and, for macOS, shorter
    /// than 104 bytes. Fails with [`io::ErrorKind::AddrInUse`] while another
    /// listener has it, and takes over what a dead one left behind.
    ///
    /// On macOS and Linux a `.lock` file stays beside the socket: it says
    /// whether the socket's listener is alive.
    pub fn bind(path: impl AsRef<Path>) -> io::Result<Self> {
        sys::socket::Listener::bind(path.as_ref()).map(Self)
    }

    /// Waits for the next connection.
    pub fn accept(&self) -> io::Result<Stream> {
        self.0.accept().map(Stream)
    }
}

/// One connection. Reading ends with `Ok(0)` once the other end is closed, or
/// once [`Stream::close`] has closed this one.
pub struct Stream(sys::socket::Stream);

impl Stream {
    /// Connects to the listener at `path`.
    pub fn connect(path: impl AsRef<Path>) -> io::Result<Self> {
        sys::socket::connect(path.as_ref()).map(Self)
    }

    /// Another handle on the same connection, so one thread can read while
    /// another writes. The connection closes when every handle is dropped, or
    /// with [`Stream::close`].
    pub fn try_clone(&self) -> io::Result<Self> {
        self.0.try_clone().map(Self)
    }

    /// How long one read or write through this handle may take before it
    /// fails with [`io::ErrorKind::TimedOut`]; without a limit for `None`. It
    /// may not be zero. A handle cloned from this one starts with the same.
    pub fn set_timeout(&mut self, timeout: Option<Duration>) -> io::Result<()> {
        sys::socket::set_timeout(&mut self.0, timeout)
    }

    /// Ends the connection for every handle on it, also while other threads
    /// read or write: a read, under way or later, ends with `Ok(0)`, and a
    /// write fails. The other end still gets what was written, and then the
    /// end. Closing again, or after the other end has gone, is fine.
    pub fn close(&self) -> io::Result<()> {
        self.0.close()
    }
}

impl Read for Stream {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if buffer.is_empty() || self.0.is_closed() {
            return Ok(0);
        }
        match self.0.read(buffer) {
            // Ended by `close`, which ran meanwhile.
            Err(_) if self.0.is_closed() => Ok(0),
            // The other end went without reading what was sent to it: Linux
            // says so where the others just end, after what it had sent.
            Err(error) if error.kind() == io::ErrorKind::ConnectionReset => Ok(0),
            read => read,
        }
    }
}

impl Write for Stream {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        if self.0.is_closed() {
            return Err(io::ErrorKind::BrokenPipe.into());
        }
        match self.0.write(buffer) {
            Ok(written) if written == buffer.len() => Ok(written),
            // `close` cut it short, whatever the system makes of that.
            _ if self.0.is_closed() => Err(io::ErrorKind::BrokenPipe.into()),
            written => written,
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        self.0.flush()
    }
}
