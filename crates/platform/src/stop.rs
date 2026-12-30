//! Hearing that this program was asked to stop: `SIGTERM` or Ctrl-C on macOS
//! and Linux, Ctrl-C or Ctrl-Break on Windows.

use std::io;

use crate::sys;

/// The requests to stop, from the moment it was made.
pub struct Requests(sys::stop::Requests);

/// Takes over the requests to stop, so that they no longer end the program. A
/// program listens once; a second call fails.
pub fn listen() -> io::Result<Requests> {
    sys::stop::listen().map(Requests)
}

impl Requests {
    /// Waits for the next request.
    pub fn wait(&mut self) -> io::Result<()> {
        self.0.wait()
    }
}
