//! A box's connections to the core. Each has a thread that reads and one that
//! writes, so a core that takes nothing never holds up the box.

use std::io::{self, Read, Write};
use std::panic::{self, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use sanctum_platform::socket::Stream;

use crate::ending::Ending;
use crate::inbox::{Event, Inbox};

/// The most read at once.
const CHUNK: usize = 64 * 1024;

/// One connection. Dropping it closes the connection once everything sent on
/// it has gone.
pub struct Connection {
    outgoing: Sender<Vec<u8>>,
}

impl Connection {
    #[cfg(test)]
    pub fn queued() -> (Self, Receiver<Vec<u8>>) {
        let (outgoing, sent) = mpsc::channel();
        (Self { outgoing }, sent)
    }

    pub fn send(&self, bytes: Vec<u8>) {
        // Fails when the connection has gone, which the box is about to hear.
        let _ = self.outgoing.send(bytes);
    }
}

/// The connections of one box that aren't over yet, dropped ones included.
#[derive(Default)]
pub struct Connections {
    open: Mutex<Vec<(u64, Option<Stream>)>>,
    ended: Condvar,
    /// Bytes sent that nobody has taken.
    waiting: AtomicUsize,
}

impl Connections {
    pub fn count(&self) -> usize {
        self.lock().len()
    }

    pub fn waiting(&self) -> usize {
        self.waiting.load(Ordering::Relaxed)
    }

    /// Counts bytes about to be sent.
    pub fn add_waiting(&self, bytes: usize) {
        self.waiting.fetch_add(bytes, Ordering::Relaxed);
    }

    /// Starts connecting to the socket at `path`. What happens goes to `inbox`.
    pub fn connect(
        self: &Arc<Self>,
        id: u64,
        path: PathBuf,
        inbox: Arc<Inbox>,
    ) -> io::Result<Connection> {
        let (outgoing, sent) = mpsc::channel();
        self.lock().push((id, None));
        let listed = Arc::new(Listed(Arc::clone(self), id));
        thread::Builder::new()
            .name("connection".into())
            .spawn(move || {
                // Whatever happened, the box hears that it is over.
                let ran = panic::catch_unwind(AssertUnwindSafe(|| {
                    read(&listed, &path, &inbox, sent).map_err(|error| error.to_string())
                }));
                let failed = match ran {
                    Ok(done) => done.err(),
                    Err(panic) => Some(Ending::panicked(&*panic).reason),
                };
                inbox.push(Event::Closed(id, failed));
                // On the list for as long as its thread is there.
                drop(listed);
            })?;
        Ok(Connection { outgoing })
    }

    /// Waits until every connection is over, and cuts those that aren't after
    /// `limit`.
    pub fn finish(&self, limit: Duration) {
        let (mut open, _) = self
            .ended
            .wait_timeout_while(self.lock(), limit, |open| !open.is_empty())
            .unwrap_or_else(PoisonError::into_inner);
        for (_, stream) in open.drain(..) {
            if let Some(stream) = stream {
                let _ = stream.close();
            }
        }
    }

    fn lock(&self) -> MutexGuard<'_, Vec<(u64, Option<Stream>)>> {
        self.open.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Takes a connection off the list when both its threads are done.
struct Listed(Arc<Connections>, u64);

impl Drop for Listed {
    fn drop(&mut self) {
        self.0.lock().retain(|(id, _)| *id != self.1);
        self.0.ended.notify_all();
    }
}

/// Connects, starts the thread that writes, and reads until either end closes.
fn read(
    listed: &Arc<Listed>,
    path: &Path,
    inbox: &Inbox,
    sent: Receiver<Vec<u8>>,
) -> io::Result<()> {
    let id = listed.1;
    let mut reader = Stream::connect(path)?;
    let writer = reader.try_clone()?;
    if let Some((_, open)) = listed.0.lock().iter_mut().find(|(open, _)| *open == id) {
        *open = Some(reader.try_clone()?);
    }
    let writing = Arc::clone(listed);
    thread::Builder::new()
        .name("connection writer".into())
        .spawn(move || write(&writing, writer, sent))?;
    inbox.push(Event::Connected(id, None));
    let mut buffer = vec![0; CHUNK];
    loop {
        match reader.read(&mut buffer) {
            Ok(0) => return Ok(()),
            Ok(length) => {
                let bytes = buffer.get(..length).unwrap_or_default().to_vec();
                if !inbox.push(Event::Data(id, bytes)) {
                    return Ok(());
                }
            }
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) => return Err(error),
        }
    }
}

/// Writes what is sent until the box drops the connection, then closes it,
/// which ends the reading too.
fn write(listed: &Listed, mut writer: Stream, sent: Receiver<Vec<u8>>) {
    let mut works = true;
    for bytes in sent {
        // One that failed has gone, as the reading thread is about to say.
        works = works && writer.write_all(&bytes).is_ok();
        listed.0.waiting.fetch_sub(bytes.len(), Ordering::Relaxed);
    }
    let _ = writer.close();
}
