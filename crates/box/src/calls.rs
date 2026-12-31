//! The calls a box offers, on the program's side of the wall. The engine's
//! shim has checked their types, but that ran in the box's own memory: every
//! pointer, length and number here is what anything could have sent.

use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use sha2::{Digest, Sha256};
use url::{Url, quirks};
use wasmtime::{Caller, Engine, Linker, Memory, ResourceLimiter, Result};

use crate::connection::{Connection, Connections};
use crate::database::{self, Database};
use crate::device_calls;
use crate::devices::Devices;
use crate::encryption;
use crate::ending::{Cause, Ending};
use crate::inbox::Inbox;
use crate::limits;
use crate::output::BoxOutput;
use crate::protocol::Start;
use crate::zones;

/// The module the engine's shim imports its calls from.
pub const BOX: &str = "box";

/// How much is hashed between two looks at the clock.
pub const HASHED_AT_ONCE: usize = 1024 * 1024;

/// Logged in a test, this makes the program panic.
#[cfg(test)]
pub const PANIC: &str = "Panic, please";

/// What the program keeps for one box, outside the box's memory.
pub struct Host {
    pub app: Start,
    manifest: Vec<u8>,
    pub output: BoxOutput,
    pub inbox: Arc<Inbox>,
    /// The box's memory, once it is there.
    pub memory: Option<Memory>,
    /// What the engine takes next.
    pub answer: Vec<u8>,
    /// When the turn under way has to be over, and how long it was given.
    pub deadline: Option<(Instant, Duration)>,
    pub timers: Timers,
    pub database: Database,
    /// How long the turn may still wait for the disk without that counting.
    pub patience: Duration,
    /// What was left of the turn when the database began to open.
    paused: Option<(Duration, Duration)>,
    connections: Arc<Connections>,
    pub devices: Arc<Devices>,
    /// The connections to the core the box may write to, or is waiting for.
    links: HashMap<u64, Link>,
    last_link: u64,
    logged: (Instant, u32),
}

struct Link {
    connection: Connection,
    is_open: bool,
    /// Written in this turn.
    written: Vec<u8>,
}

impl Host {
    pub fn new(
        app: Start,
        manifest: Vec<u8>,
        output: BoxOutput,
        inbox: Arc<Inbox>,
        connections: Arc<Connections>,
        devices: Arc<Devices>,
    ) -> Self {
        let place = app.data.clone().zip(app.data_mb);
        Self {
            database: Database::new(
                place.map(|(path, megabytes)| (path, u64::from(megabytes) * 1024 * 1024)),
            ),
            patience: Duration::ZERO,
            paused: None,
            app,
            manifest,
            output,
            inbox,
            memory: None,
            answer: Vec::new(),
            deadline: None,
            timers: Timers::default(),
            connections,
            devices,
            links: HashMap::new(),
            last_link: 0,
            logged: (Instant::now(), 0),
        }
    }

    /// Fails once the turn has taken too long, or the box should have stopped.
    pub fn check_time(&self) -> Result<(), Ending> {
        if self.inbox.must_end() {
            return Err(Ending::stopped_late());
        }
        match self.deadline {
            Some((over, limit)) if Instant::now() >= over => Err(Ending::time(limit)),
            _ => Ok(()),
        }
    }

    /// Gives the box the time to load, for opening its database.
    pub fn start_opening(&mut self) {
        let now = Instant::now();
        self.paused = self
            .deadline
            .map(|(over, limit)| (over.saturating_duration_since(now), limit));
        self.deadline = Some((now + limits::LOAD, limits::LOAD));
    }

    /// Goes on with the turn it was in.
    pub fn end_opening(&mut self) {
        if let Some((left, limit)) = self.paused.take() {
            self.deadline = Some((Instant::now() + left, limit));
        }
    }

    /// Gives the turn back what it waited for the disk.
    pub fn waited(&mut self, took: Duration) {
        let waited = took.min(self.patience);
        self.patience -= waited;
        if let Some((over, _)) = &mut self.deadline {
            *over += waited;
        }
    }

    /// Marks a connection open. Answers whether the box still has it.
    pub fn opened(&mut self, connection: u64) -> bool {
        self.links
            .get_mut(&connection)
            .map(|link| link.is_open = true)
            .is_some()
            || self.devices.opened(connection)
    }

    /// Whether the box is to get bytes that arrived on a connection.
    pub fn takes(&self, connection: u64) -> bool {
        self.links.contains_key(&connection) || self.devices.took(connection)
    }

    /// Lets go of a connection. Answers whether the box still had it.
    pub fn closed(&mut self, connection: u64) -> bool {
        self.links.remove(&connection).is_some() || self.devices.closed(connection)
    }

    /// Closes a connection once what was written has gone.
    fn close(&mut self, connection: u64) {
        if self.links.remove(&connection).is_none() {
            self.devices.close(connection);
        }
    }

    /// Sends what each connection was given since the last time, together.
    pub fn send_written(&mut self) {
        for link in self.links.values_mut() {
            link.send();
        }
        self.devices.send_written();
    }

    /// The id of a connection about to start.
    pub fn next_link(&mut self) -> u64 {
        self.last_link += 1;
        self.last_link
    }

    fn log(&mut self, text: &[u8]) -> Result<(), Ending> {
        #[cfg(test)]
        assert!(text != PANIC.as_bytes(), "as the test asked");
        #[cfg(test)]
        crate::crashes::add(
            self.app.data.as_deref(),
            crate::crashes::Step::Said(String::from_utf8_lossy(text).into()),
        );
        let (since, lines) = &mut self.logged;
        if since.elapsed() >= limits::LOG_WINDOW {
            (*since, *lines) = (Instant::now(), 0);
        }
        *lines += 1;
        if *lines > limits::LOG_LINES {
            return Err(Ending::failed(format!(
                "It logged over {} lines in {} seconds",
                limits::LOG_LINES,
                limits::LOG_WINDOW.as_secs()
            )));
        }
        self.output.log(line(text));
        Ok(())
    }

    fn connect_core(&mut self) -> Result<f64, Ending> {
        if self.connections.count() >= limits::CONNECTIONS {
            return Err(Ending::failed(format!(
                "It had over {} connections at once",
                limits::CONNECTIONS
            )));
        }
        let id = self.next_link();
        let connection = self
            .connections
            .connect(id, self.app.core.clone(), Arc::clone(&self.inbox))
            .map_err(|error| Ending::at_fault(format!("No thread for its connection: {error}")))?;
        let link = Link {
            connection,
            is_open: false,
            written: Vec::new(),
        };
        self.links.insert(id, link);
        Ok(id as f64)
    }

    fn write(&mut self, connection: Option<u64>, bytes: &[u8]) -> Result<(), Ending> {
        let Some(id) = connection else {
            return Ok(());
        };
        let Some(link) = self.links.get_mut(&id) else {
            return self.devices.write(id, bytes);
        };
        if !link.is_open {
            return Ok(());
        }
        if self.connections.waiting().saturating_add(bytes.len()) > limits::WAITING_BYTES {
            return Err(Ending::failed(format!(
                "It wrote over {} MB that nobody has taken",
                limits::WAITING_BYTES / 1024 / 1024
            )));
        }
        self.connections.add_waiting(bytes.len());
        link.written.extend_from_slice(bytes);
        Ok(())
    }
}

impl Link {
    fn send(&mut self) {
        if !self.written.is_empty() {
            self.connection.send(std::mem::take(&mut self.written));
        }
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        self.send();
    }
}

/// Keeps the engine's memory within the app's.
impl ResourceLimiter for Host {
    fn memory_growing(&mut self, _: usize, desired: usize, _: Option<usize>) -> Result<bool> {
        if desired > self.app.memory_mb as usize * 1024 * 1024 {
            return Err(Ending::memory(self.app.memory_mb).into());
        }
        Ok(true)
    }

    fn table_growing(&mut self, current: usize, desired: usize, _: Option<usize>) -> Result<bool> {
        // The engine's table is as large as it was built.
        Ok(current == 0 || desired <= current)
    }
}

/// A box's timers, by when they run out and then by age.
#[derive(Default)]
pub struct Timers {
    due: BTreeSet<(Instant, u64)>,
    by_id: HashMap<u64, Instant>,
    last: u64,
}

impl Timers {
    pub fn next(&self) -> Option<Instant> {
        self.due.first().map(|(due, _)| *due)
    }

    /// Takes the first timer off, as it has run out.
    pub fn pop(&mut self) -> Option<u64> {
        let (_, id) = self.due.pop_first()?;
        self.by_id.remove(&id);
        Some(id)
    }

    fn set(&mut self, ms: f64) -> Result<f64, Ending> {
        if self.by_id.len() >= limits::TIMERS {
            return Err(Ending::failed(format!(
                "It had over {} timers at once",
                limits::TIMERS
            )));
        }
        // A century for all that is longer. What isn't a number is due at once.
        let ms = if ms > 0.0 { ms.min(3.2e12) } else { 0.0 };
        let wait = Duration::from_secs_f64(ms / 1000.0);
        let due = Instant::now() + wait;
        self.last += 1;
        self.due.insert((due, self.last));
        self.by_id.insert(self.last, due);
        Ok(self.last as f64)
    }

    fn clear(&mut self, id: u64) {
        if let Some(due) = self.by_id.remove(&id) {
            self.due.remove(&(due, id));
        }
    }
}

/// The id a number stands for, or none.
fn id(number: f64) -> Option<u64> {
    let id = number as u64;
    (id as f64 == number).then_some(id)
}

/// Text from the box, cut to what one line may hold.
fn line(text: &[u8]) -> String {
    let kept = text.get(..limits::LINE_BYTES).unwrap_or(text);
    let mut line = String::from_utf8_lossy(kept).into_owned();
    if kept.len() < text.len() {
        line.push('…');
    }
    line
}

/// The box's memory and what the program keeps for it.
pub fn parts<'a>(caller: &'a mut Caller<'_, Host>) -> Result<(&'a mut [u8], &'a mut Host)> {
    let memory = caller
        .data()
        .memory
        .ok_or_else(|| Ending::failed("It called out before it had started"))?;
    Ok(memory.data_and_store_mut(caller))
}

/// Where in the box's memory `length` bytes at `at` are.
fn range(at: u32, length: u32) -> std::ops::Range<usize> {
    let at = at as usize;
    at..at.saturating_add(length as usize)
}

fn outside() -> Ending {
    Ending::failed("Its engine pointed outside its memory")
}

pub fn read(memory: &[u8], at: u32, length: u32) -> Result<&[u8], Ending> {
    memory.get(range(at, length)).ok_or_else(outside)
}

pub fn room(memory: &mut [u8], at: u32, length: u32) -> Result<&mut [u8], Ending> {
    memory.get_mut(range(at, length)).ok_or_else(outside)
}

/// The URL's parts, as the URL Standard's getters write them, each ended by a
/// 0, which a URL never holds.
fn url_parts(url: &[u8], base: Option<&[u8]>) -> Option<Vec<u8>> {
    let text = |bytes| std::str::from_utf8(bytes).ok();
    let base = match base {
        Some(base) => Some(Url::parse(text(base)?).ok()?),
        None => None,
    };
    let url = Url::options()
        .base_url(base.as_ref())
        .parse(text(url)?)
        .ok()?;
    let parts = [
        quirks::href(&url),
        &quirks::origin(&url),
        quirks::protocol(&url),
        quirks::username(&url),
        quirks::password(&url),
        quirks::host(&url),
        quirks::hostname(&url),
        quirks::port(&url),
        quirks::pathname(&url),
        quirks::search(&url),
        quirks::hash(&url),
    ];
    Some((parts.join("\0") + "\0").into_bytes())
}

/// Everything the engine can call. It has nothing else: an engine that asks
/// for more doesn't start.
pub fn linker(engine: &Engine) -> Result<Linker<Host>> {
    type Call<'a> = Caller<'a, Host>;
    let mut linker = Linker::new(engine);
    linker.func_wrap(BOX, "take", |mut call: Call, to: u32, length: u32| {
        let (memory, host) = parts(&mut call)?;
        let answer = std::mem::take(&mut host.answer);
        if answer.len() != length as usize {
            return Err(Ending::failed("Its engine took an answer it wasn't given").into());
        }
        room(memory, to, length)?.copy_from_slice(&answer);
        Ok(())
    })?;
    linker.func_wrap(
        BOX,
        "threw",
        |mut call: Call, at: u32, length: u32, stack: u32, stack_length: u32| -> Result<()> {
            let (memory, host) = parts(&mut call)?;
            let reason = line(read(memory, at, length)?);
            let stack = line(read(memory, stack, stack_length)?);
            if !stack.is_empty() {
                host.output.log(format!("{reason}\n{stack}"));
            }
            Err(Ending::failed(reason).into())
        },
    )?;
    linker.func_wrap(BOX, "out_of_memory", |call: Call| -> Result<()> {
        Err(Ending::memory(call.data().app.memory_mb).into())
    })?;
    linker.func_wrap(
        BOX,
        "end",
        |mut call: Call, code: f64, at: u32, length: u32| -> Result<()> {
            let (memory, _) = parts(&mut call)?;
            let reason = line(read(memory, at, length)?);
            let whole = code as i32;
            let code = if f64::from(whole) == code { whole } else { 1 };
            Err(Ending {
                code,
                reason,
                cause: Cause::App,
            }
            .into())
        },
    )?;
    linker.func_wrap(BOX, "app_id", |mut call: Call| {
        let host = call.data_mut();
        host.answer = host.app.id.clone().into_bytes();
        host.answer.len() as u32
    })?;
    linker.func_wrap(BOX, "app_manifest", |mut call: Call| {
        let host = call.data_mut();
        host.answer = host.manifest.clone();
        host.answer.len() as u32
    })?;
    linker.func_wrap(BOX, "log", |mut call: Call, at: u32, length: u32| {
        let (memory, host) = parts(&mut call)?;
        Ok(host.log(read(memory, at, length)?)?)
    })?;
    linker.func_wrap(BOX, "connect_core", |mut call: Call| {
        Ok(call.data_mut().connect_core()?)
    })?;
    linker.func_wrap(
        BOX,
        "write",
        |mut call: Call, connection: f64, at: u32, length: u32| {
            let (memory, host) = parts(&mut call)?;
            Ok(host.write(id(connection), read(memory, at, length)?)?)
        },
    )?;
    linker.func_wrap(BOX, "close", |mut call: Call, connection: f64| {
        if let Some(id) = id(connection) {
            call.data_mut().close(id);
        }
    })?;
    linker.func_wrap(BOX, "set_timer", |mut call: Call, ms: f64| {
        Ok(call.data_mut().timers.set(ms)?)
    })?;
    linker.func_wrap(BOX, "clear_timer", |mut call: Call, timer: f64| {
        if let Some(id) = id(timer) {
            call.data_mut().timers.clear(id);
        }
    })?;
    linker.func_wrap(BOX, "random", |mut call: Call, to: u32, length: u32| {
        let (memory, _) = parts(&mut call)?;
        getrandom::fill(room(memory, to, length)?).map_err(|error| {
            Ending::at_fault(format!("The system gave no random bytes: {error}"))
        })?;
        Ok(())
    })?;
    linker.func_wrap(
        BOX,
        "sha256",
        |mut call: Call, at: u32, length: u32, to: u32| {
            let (memory, host) = parts(&mut call)?;
            let mut hash = Sha256::new();
            for part in read(memory, at, length)?.chunks(HASHED_AT_ONCE) {
                hash.update(part);
                host.check_time()?;
            }
            room(memory, to, 32)?.copy_from_slice(&hash.finalize());
            Ok(())
        },
    )?;
    linker.func_wrap(
        BOX,
        "parse_url",
        |mut call: Call, at: u32, length: u32, base: u32, base_length: u32| {
            let (memory, host) = parts(&mut call)?;
            if length.max(base_length) as usize > limits::URL_BYTES {
                return Err(Ending::failed("It parsed a URL of over 1 MB").into());
            }
            let base = match base {
                0 => None,
                at => Some(read(memory, at, base_length)?),
            };
            let Some(answer) = url_parts(read(memory, at, length)?, base) else {
                return Ok(-1);
            };
            host.answer = answer;
            Ok(host.answer.len() as i32)
        },
    )?;
    device_calls::add(&mut linker)?;
    encryption::add(&mut linker)?;
    linker.func_wrap(
        BOX,
        "zone_offset",
        |mut call: Call, at: u32, length: u32, ms: f64| {
            let (memory, _) = parts(&mut call)?;
            Ok(zones::offset(read(memory, at, length)?, ms).unwrap_or(i32::MIN))
        },
    )?;
    database::link(&mut linker)?;
    linker.func_wrap(BOX, "now", || {
        SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .map_or(0, |now| now.as_nanos() as i64)
    })?;
    Ok(linker)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::TryRecvError;

    fn host(output: &crate::output::Output) -> Host {
        let inbox = Arc::new(Inbox::default());
        Host::new(
            Start {
                id: "sanctum.example".into(),
                package: "unused".into(),
                core: "unused".into(),
                memory_mb: 64,
                reach: None,
                data: None,
                data_mb: None,
            },
            Vec::new(),
            output.of("sanctum.example"),
            Arc::clone(&inbox),
            Arc::new(Connections::default()),
            Arc::new(Devices::new(|_| false, inbox, None)),
        )
    }

    #[test]
    fn waiting_for_the_disk_does_not_use_up_the_turn() {
        let (output, _) = crate::output::Output::start(std::io::sink()).unwrap();
        let mut host = host(&output);
        let over = Instant::now() + limits::TURN;
        host.deadline = Some((over, limits::TURN));
        host.patience = limits::DISK;
        let gained = |host: &Host| host.deadline.unwrap().0 - over;

        host.waited(Duration::from_secs(3));
        assert_eq!(gained(&host), Duration::from_secs(3));
        // A turn doesn't wait for ever.
        for _ in 0..10 {
            host.waited(Duration::from_secs(3));
        }
        assert_eq!(gained(&host), limits::DISK);
    }

    #[test]
    fn a_turns_writes_are_one_queued_batch_per_connection() {
        let (output, writing) = crate::output::Output::start(std::io::sink()).unwrap();
        let mut host = host(&output);
        let (connection, sent) = Connection::queued();
        host.links.insert(
            1,
            Link {
                connection,
                is_open: true,
                written: Vec::new(),
            },
        );
        let mut expected = Vec::new();
        for n in 0..1000 {
            let bytes = [n as u8; 20];
            host.write(Some(1), &bytes).unwrap();
            expected.extend_from_slice(&bytes);
        }
        assert_eq!(sent.try_recv(), Err(TryRecvError::Empty));
        host.send_written();
        assert_eq!(sent.try_recv().unwrap(), expected);
        assert_eq!(sent.try_recv(), Err(TryRecvError::Empty));
        host.send_written();
        assert_eq!(sent.try_recv(), Err(TryRecvError::Empty));
        host.write(Some(1), &[7]).unwrap();
        host.send_written();
        assert_eq!(sent.try_recv().unwrap(), [7]);
        assert_eq!(sent.try_recv(), Err(TryRecvError::Empty));
        drop((host, output));
        writing.join().unwrap();
    }
}
