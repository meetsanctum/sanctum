//! A box's connections to devices on the home's network. Every step of theirs
//! happens under one lock: checking and opening, each read and each write, and
//! cutting what the app may no longer reach. So once a change of its reach lets
//! go of the lock, nothing it took away is open.
//!
//! A socket is only ever aborted, which discards what the system still had to
//! send, so nothing goes on after it.

use std::collections::{HashMap, VecDeque};
use std::io::{self, Read, Write};
use std::net::{Shutdown, SocketAddrV4};
use std::panic::{self, AssertUnwindSafe};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use mio::net::TcpStream;
use mio::{Events, Interest, Poll, Registry, Token, Waker};
use sanctum_platform::tcp;
use socket2::SockRef;

use crate::ending::Ending;
use crate::inbox::{Event, Inbox};
use crate::limits;
use crate::reach::{IsDevice, Reach, destination};

/// What wakes the thread. No connection has this id.
const WAKE: Token = Token(0);
/// Reads after which a device that goes on sending on a connection the app
/// closed is cut off.
const UNHEARD_READS: usize = 64;

/// A device that sends this makes the program panic in a test.
#[cfg(test)]
const PANIC: &[u8] = b"Panic, please";

pub struct Devices {
    is_device: IsDevice,
    inbox: Arc<Inbox>,
    state: Mutex<State>,
    changed: Condvar,
}

#[derive(Default)]
struct State {
    reach: Option<Reach>,
    links: HashMap<u64, Link>,
    /// Those written to in this turn.
    written: Vec<u64>,
    /// Bytes written that no device has taken.
    waiting: usize,
    /// When the window began, and the connections started in it.
    started: Option<(Instant, u32)>,
    /// There from the first connection on.
    waits: Option<Waits>,
    is_over: bool,
}

/// The thread that waits for the sockets, and what it is told with.
struct Waits {
    registry: Registry,
    waker: Waker,
    thread: JoinHandle<()>,
}

struct Link {
    /// None for one that was refused.
    to: Option<SocketAddrV4>,
    phase: Phase,
    /// Written and not taken yet.
    out: VecDeque<u8>,
    /// Bytes the system has taken for the device.
    sent: u64,
    /// There once it is open.
    ending: Option<tcp::Ending>,
    /// Reads that wait for the box.
    queued: usize,
    can_read: bool,
    can_write: bool,
    /// The app has heard that it is open.
    is_open: bool,
    is_written: bool,
    is_cut: bool,
}

enum Phase {
    Connecting(TcpStream, Instant),
    Open(TcpStream),
    /// The app has closed it. Nothing of it reaches the app any more.
    Closing(Closing),
    /// It has no socket, and the app is about to hear so.
    Over,
}

struct Closing {
    socket: TcpStream,
    until: Instant,
    reads_left: usize,
    is_shut: bool,
    /// When to look whether its end can be shut.
    look: Option<Instant>,
}

/// Where a connection stands after a step.
enum Step {
    Going,
    Ended,
}

impl Devices {
    pub fn new(is_device: IsDevice, inbox: Arc<Inbox>, reach: Option<Reach>) -> Self {
        Self {
            is_device,
            inbox,
            state: Mutex::new(State {
                reach,
                ..State::default()
            }),
            changed: Condvar::new(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Replaces what the app may reach. Once this returns, every connection to
    /// anything else is gone, and nothing it brought waits for the app.
    pub fn change_reach(&self, reach: Reach) -> Result<(), String> {
        let mut state = self.lock();
        if let Some(now) = &state.reach
            && now.count >= reach.count
        {
            let (new, now) = (reach.count, now.count);
            return Err(format!("reach {new} is no newer than {now}"));
        }
        let State { links, waiting, .. } = &mut *state;
        links.retain(|id, link| {
            let Some(to) = link.to.filter(|to| !reach.allows(*to)) else {
                return true;
            };
            link.drop_unsent(waiting);
            if matches!(link.phase, Phase::Closing(_)) {
                return false;
            }
            link.phase = Phase::Over;
            link.is_cut = true;
            self.inbox.forget_device(*id);
            self.inbox
                .push_device(Event::Closed(*id, Some(refusal(to))));
            true
        });
        state.reach = Some(reach);
        self.changed.notify_all();
        Ok(())
    }

    /// Starts a connection. What becomes of it goes to the inbox.
    pub fn connect(self: &Arc<Self>, id: u64, address: &[u8], port: f64) -> Result<(), Ending> {
        let mut state = self.lock();
        state.count_start()?;
        if state.links.len() >= limits::DEVICE_LINKS {
            return Err(Ending::failed(format!(
                "It had over {} connections to devices whose end it hadn't heard of",
                limits::DEVICE_LINKS
            )));
        }
        let link = match self.open(&mut state, id, destination(address, port)) {
            Ok((socket, to)) => {
                let until = Instant::now() + limits::CONNECT;
                Link::new(Phase::Connecting(socket, until), Some(to))
            }
            Err(reason) => {
                self.inbox.push_device(Event::Closed(id, Some(reason)));
                Link::new(Phase::Over, None)
            }
        };
        state.links.insert(id, link);
        // The thread waits no longer than this one may take.
        state.wake();
        Ok(())
    }

    /// The one place that opens a connection to the network.
    fn open(
        self: &Arc<Self>,
        state: &mut State,
        id: u64,
        to: Option<SocketAddrV4>,
    ) -> Result<(TcpStream, SocketAddrV4), String> {
        let to = to.ok_or("A device has an IPv4 address and a port from 1 to 65535")?;
        let may = state.reach.as_ref().is_some_and(|reach| reach.allows(to));
        if !may || !(self.is_device)(*to.ip()) {
            return Err(refusal(to));
        }
        let sockets = state.links.values().filter(|link| link.has_socket());
        if sockets.count() >= limits::DEVICE_CONNECTIONS {
            return Err(format!(
                "The app has {} connections to devices already",
                limits::DEVICE_CONNECTIONS
            ));
        }
        let mut start = || -> io::Result<TcpStream> {
            let registry = match &state.waits {
                Some(waits) => &waits.registry,
                None => &state.waits.insert(self.wait()?).registry,
            };
            let mut socket = TcpStream::connect(to.into())?;
            if let Err(error) = SockRef::from(&socket).set_linger(Some(Duration::ZERO)) {
                // macOS refuses it once the device has refused the connection.
                return Err(socket.take_error()?.unwrap_or(error));
            }
            let interest = Interest::READABLE | Interest::WRITABLE;
            registry.register(&mut socket, Token(id as usize), interest)?;
            Ok(socket)
        };
        let socket = start().map_err(|error| error.to_string())?;
        Ok((socket, to))
    }

    /// Starts the thread.
    fn wait(self: &Arc<Self>) -> io::Result<Waits> {
        let poll = Poll::new()?;
        let registry = poll.registry().try_clone()?;
        let waker = Waker::new(&registry, WAKE)?;
        let devices = Arc::clone(self);
        let thread = thread::Builder::new()
            .name("devices".into())
            .spawn(move || {
                let ran = panic::catch_unwind(AssertUnwindSafe(|| devices.run(poll)));
                let failed = match ran {
                    Ok(Ok(())) => return,
                    Ok(Err(error)) => format!("Its connections can't be waited for: {error}"),
                    Err(panic) => Ending::panicked(&*panic).reason,
                };
                devices.lock().links.clear();
                devices.changed.notify_all();
                devices.inbox.push_device(Event::Failed(failed));
            })?;
        Ok(Waits {
            registry,
            waker,
            thread,
        })
    }

    fn run(&self, mut poll: Poll) -> io::Result<()> {
        let mut events = Events::with_capacity(64);
        loop {
            let wait = {
                let state = self.lock();
                if state.is_over {
                    return Ok(());
                }
                let next = state.links.values().filter_map(Link::next).min();
                next.map(|until| until.saturating_duration_since(Instant::now()))
            };
            match poll.poll(&mut events, wait) {
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                polled => polled?,
            }
            let mut state = self.lock();
            for event in &events {
                let id = event.token().0 as u64;
                if let Some(link) = state.links.get_mut(&id) {
                    let is_over = event.is_error() || event.is_read_closed();
                    link.can_read |= event.is_readable() || is_over;
                    link.can_write |= event.is_writable() || is_over;
                    self.step(&mut state, id);
                }
            }
            let now = Instant::now();
            let mut late = Vec::new();
            for (id, link) in &state.links {
                if link.next().is_some_and(|next| next <= now) {
                    late.push((*id, link.until().is_some_and(|until| until <= now)));
                }
            }
            for (id, is_late) in late {
                if !is_late {
                    self.step(&mut state, id);
                    continue;
                }
                let seconds = limits::CONNECT.as_secs();
                let reason = format!("The device didn't connect within {seconds} seconds");
                self.over(&mut state, id, Some(reason));
            }
        }
    }

    /// Takes a connection as far as its socket and the box let it go.
    fn step(&self, state: &mut State, id: u64) {
        let Some(link) = state.links.get_mut(&id) else {
            return;
        };
        match link.step(id, &self.inbox, &mut state.waiting) {
            Ok(Step::Going) => {}
            Ok(Step::Ended) => self.over(state, id, None),
            Err(error) => self.over(state, id, Some(error.to_string())),
        }
    }

    /// Lets go of a connection's socket, and tells the app unless it closed it.
    fn over(&self, state: &mut State, id: u64, error: Option<String>) {
        let Some(link) = state.links.get_mut(&id) else {
            return;
        };
        link.drop_unsent(&mut state.waiting);
        if matches!(link.phase, Phase::Closing(_)) {
            state.links.remove(&id);
            self.changed.notify_all();
        } else {
            link.phase = Phase::Over;
            self.inbox.push_device(Event::Closed(id, error));
        }
    }

    /// The app is about to hear that a connection is open. Answers whether it
    /// still should.
    pub fn opened(&self, id: u64) -> bool {
        let mut state = self.lock();
        let link = state.links.get_mut(&id).filter(|link| link.is_heard());
        link.map(|link| link.is_open = true).is_some()
    }

    /// The app is about to get what one read brought, so there is room for the
    /// next. Answers whether it still should.
    pub fn took(&self, id: u64) -> bool {
        let mut state = self.lock();
        let Some(link) = state.links.get_mut(&id).filter(|link| link.is_heard()) else {
            return false;
        };
        link.queued = link.queued.saturating_sub(1);
        self.step(&mut state, id);
        true
    }

    /// The app is about to hear that a connection is over. Answers whether it
    /// still should.
    pub fn closed(&self, id: u64) -> bool {
        self.lock().links.remove(&id).is_some()
    }

    /// Adds to what goes to a device as the turn ends.
    pub fn write(&self, id: u64, bytes: &[u8]) -> Result<(), Ending> {
        let mut state = self.lock();
        let state = &mut *state;
        let Some(link) = state.links.get_mut(&id) else {
            return Ok(());
        };
        if !link.is_open || !matches!(link.phase, Phase::Open(_)) || bytes.is_empty() {
            return Ok(());
        }
        if link.out.len().saturating_add(bytes.len()) > limits::DEVICE_WAITING_BYTES {
            let megabytes = limits::DEVICE_WAITING_BYTES / 1024 / 1024;
            let reason = format!("Over {megabytes} MB waited that the device hasn't taken");
            self.over(state, id, Some(reason));
            return Ok(());
        }
        if state.waiting + bytes.len() > limits::WAITING_BYTES {
            let megabytes = limits::WAITING_BYTES / 1024 / 1024;
            return Err(Ending::failed(format!(
                "It wrote over {megabytes} MB that no device has taken"
            )));
        }
        state.waiting += bytes.len();
        link.out.extend(bytes);
        if !link.is_written {
            link.is_written = true;
            state.written.push(id);
        }
        Ok(())
    }

    /// Sends what the turn wrote.
    pub fn send_written(&self) {
        let mut state = self.lock();
        for id in std::mem::take(&mut state.written) {
            if let Some(link) = state.links.get_mut(&id) {
                link.is_written = false;
                self.step(&mut state, id);
            }
        }
    }

    /// Closes a connection for the app, which hears no more of it.
    pub fn close(&self, id: u64) {
        let mut state = self.lock();
        self.inbox.forget_device(id);
        self.start_closing(&mut state, id, Instant::now() + limits::CLOSE);
        state.wake();
    }

    fn start_closing(&self, state: &mut State, id: u64, until: Instant) {
        let Some(link) = state.links.get_mut(&id) else {
            return;
        };
        match std::mem::replace(&mut link.phase, Phase::Over) {
            Phase::Open(socket) => {
                link.phase = Phase::Closing(Closing {
                    socket,
                    until,
                    reads_left: UNHEARD_READS,
                    is_shut: false,
                    look: None,
                });
            }
            Phase::Closing(mut closing) => {
                closing.until = closing.until.min(until);
                link.phase = Phase::Closing(closing);
            }
            Phase::Connecting(..) | Phase::Over => {
                state.links.remove(&id);
                return;
            }
        }
        self.step(state, id);
    }

    /// Starts closing every connection, as the box is over.
    pub fn close_all(&self, until: Instant) {
        let mut state = self.lock();
        for id in state.links.keys().copied().collect::<Vec<_>>() {
            self.start_closing(&mut state, id, until);
        }
        state.wake();
    }

    /// Waits until every connection is over, cuts those that aren't by `until`,
    /// and ends the thread.
    pub fn finish(&self, until: Instant) {
        let limit = until.saturating_duration_since(Instant::now());
        let (mut state, _) = self
            .changed
            .wait_timeout_while(self.lock(), limit, |state| !state.links.is_empty())
            .unwrap_or_else(PoisonError::into_inner);
        state.links.clear();
        state.is_over = true;
        state.wake();
        let waits = state.waits.take();
        drop(state);
        if let Some(waits) = waits {
            // It catches its own panics.
            let _ = waits.thread.join();
        }
    }
}

/// Why the app can't connect there, or no longer is connected.
fn refusal(to: SocketAddrV4) -> String {
    format!("The app may not reach {to}")
}

impl State {
    fn wake(&self) {
        if let Some(waits) = &self.waits {
            // Fails only when the system can't, and then waiting fails as well.
            let _ = waits.waker.wake();
        }
    }

    fn count_start(&mut self) -> Result<(), Ending> {
        let (since, count) = match self.started {
            Some((since, count)) if since.elapsed() < limits::CONNECT_WINDOW => (since, count),
            _ => (Instant::now(), 0),
        };
        if count >= limits::CONNECTS {
            return Err(Ending::failed(format!(
                "It started over {} connections to devices in {} seconds",
                limits::CONNECTS,
                limits::CONNECT_WINDOW.as_secs()
            )));
        }
        self.started = Some((since, count + 1));
        Ok(())
    }
}

impl Link {
    fn new(phase: Phase, to: Option<SocketAddrV4>) -> Self {
        Self {
            to,
            phase,
            out: VecDeque::new(),
            sent: 0,
            ending: None,
            queued: 0,
            can_read: false,
            can_write: false,
            is_open: false,
            is_written: false,
            is_cut: false,
        }
    }

    /// When it is given up, if nothing happens before.
    fn until(&self) -> Option<Instant> {
        match &self.phase {
            Phase::Connecting(_, until) => Some(*until),
            Phase::Closing(closing) => Some(closing.until),
            Phase::Open(_) | Phase::Over => None,
        }
    }

    /// When something is to be done about it, if nothing happens before.
    fn next(&self) -> Option<Instant> {
        match &self.phase {
            Phase::Closing(Closing { until, look, .. }) => {
                Some(look.map_or(*until, |look| look.min(*until)))
            }
            _ => self.until(),
        }
    }

    fn has_socket(&self) -> bool {
        !matches!(self.phase, Phase::Over)
    }

    /// Whether the app hears what has arrived.
    fn is_heard(&self) -> bool {
        !self.is_cut && !matches!(self.phase, Phase::Closing(_))
    }

    fn drop_unsent(&mut self, waiting: &mut usize) {
        *waiting -= self.out.len();
        self.out = VecDeque::new();
    }

    fn step(&mut self, id: u64, inbox: &Inbox, waiting: &mut usize) -> io::Result<Step> {
        if matches!(self.phase, Phase::Connecting(..)) {
            if !self.has_connected()? {
                return Ok(Step::Going);
            }
            if let Phase::Connecting(socket, _) = std::mem::replace(&mut self.phase, Phase::Over) {
                // What a turn writes goes together already. Without it, it is
                // only slower.
                let _ = socket.set_nodelay(true);
                self.ending = Some(tcp::Ending::new(&socket)?);
                self.phase = Phase::Open(socket);
            }
            inbox.push_device(Event::Connected(id));
        }
        self.send(waiting)?;
        self.receive(id, inbox)
    }

    fn has_connected(&mut self) -> io::Result<bool> {
        let Phase::Connecting(socket, _) = &self.phase else {
            return Ok(true);
        };
        if !(self.can_read || self.can_write) {
            return Ok(false);
        }
        if let Some(error) = socket.take_error()? {
            return Err(error);
        }
        match socket.peer_addr() {
            Ok(_) => Ok(true),
            Err(error) if error.kind() == io::ErrorKind::NotConnected => {
                (self.can_read, self.can_write) = (false, false);
                Ok(false)
            }
            Err(error) => Err(error),
        }
    }

    fn send(&mut self, waiting: &mut usize) -> io::Result<()> {
        let (Phase::Open(socket) | Phase::Closing(Closing { socket, .. })) = &mut self.phase else {
            return Ok(());
        };
        while self.can_write && !self.out.is_empty() {
            match socket.write(self.out.as_slices().0) {
                Ok(length) => {
                    self.out.drain(..length);
                    *waiting -= length;
                    self.sent += length as u64;
                }
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => self.can_write = false,
                Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
                Err(error) => return Err(error),
            }
        }
        if self.out.is_empty() {
            // An idle connection keeps no room for what it sent.
            self.out = VecDeque::new();
            if let (Phase::Closing(closing), Some(ending)) = (&mut self.phase, &self.ending)
                && !closing.is_shut
            {
                // Until then a change of the app's reach still has to discard
                // what the device hasn't got.
                if ending.can_shut(&closing.socket, self.sent)? {
                    closing.look = None;
                    closing.is_shut = true;
                    closing.socket.shutdown(Shutdown::Write)?;
                } else {
                    closing.look = Some(Instant::now() + limits::LOOK_AGAIN);
                }
            }
        }
        Ok(())
    }

    fn receive(&mut self, id: u64, inbox: &Inbox) -> io::Result<Step> {
        let mut chunk = [0; limits::DEVICE_CHUNK];
        while self.can_read {
            let read = match &mut self.phase {
                // The rest stays in the network.
                Phase::Open(_) if self.queued >= limits::DEVICE_CHUNKS => break,
                Phase::Open(socket) => socket.read(&mut chunk),
                Phase::Closing(closing) if closing.reads_left == 0 => return Ok(Step::Ended),
                Phase::Closing(closing) => {
                    closing.reads_left -= 1;
                    closing.socket.read(&mut chunk)
                }
                Phase::Connecting(..) | Phase::Over => break,
            };
            match read {
                Ok(0) => return Ok(Step::Ended),
                Ok(length) => {
                    let bytes = chunk.get(..length).unwrap_or_default();
                    #[cfg(test)]
                    assert!(bytes != PANIC, "as the test asked");
                    if matches!(self.phase, Phase::Open(_)) {
                        self.queued += 1;
                        inbox.push_device(Event::Data(id, bytes.to_vec()));
                    }
                }
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => self.can_read = false,
                Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
                Err(error) => return Err(error),
            }
        }
        Ok(Step::Going)
    }
}

#[cfg(test)]
mod tests {
    use std::net::{Ipv4Addr, TcpListener};

    use super::*;
    use crate::inbox::Next;

    const SOON: Duration = Duration::from_secs(10);

    fn reach(count: u64, ports: &[u16]) -> Reach {
        let reach = serde_json::json!({
            "count": count, "addresses": ["127.0.0.1"], "ports": ports,
        });
        serde_json::from_value(reach).unwrap()
    }

    /// A device on this computer, and connections that may reach it.
    fn device() -> (TcpListener, u16, Arc<Inbox>, Arc<Devices>) {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let inbox = Arc::new(Inbox::default());
        let devices = Devices::new(|_| true, Arc::clone(&inbox), Some(reach(0, &[port])));
        (listener, port, inbox, Arc::new(devices))
    }

    fn next(inbox: &Inbox) -> Next {
        inbox.next(Some(Instant::now() + SOON))
    }

    /// Cut in the moments in which it connects, in each round a little later.
    /// Nobody accepts them, so there are fewer than a listener keeps waiting.
    #[test]
    fn a_connection_that_is_still_opening_is_cut() {
        let (_listener, port, inbox, devices) = device();
        for round in 1..=100 {
            devices.connect(round, b"127.0.0.1", port.into()).unwrap();
            let since = Instant::now();
            while since.elapsed() < Duration::from_micros(round) {}
            devices.change_reach(reach(2 * round, &[])).unwrap();
            let refusal = format!("The app may not reach 127.0.0.1:{port}");
            let closed = Next::Event(Event::Closed(round, Some(refusal)));
            assert_eq!(next(&inbox), closed);
            assert_eq!(inbox.next(Some(Instant::now())), Next::Due);
            assert!(devices.closed(round));
            devices.change_reach(reach(2 * round + 1, &[port])).unwrap();
        }
        devices.finish(Instant::now() + SOON);
    }

    /// Event delivery stays paused until the permission change has returned.
    #[test]
    fn a_busy_box_never_gets_what_waited_for_it() {
        let (listener, port, inbox, devices) = device();
        devices.connect(1, b"127.0.0.1", port.into()).unwrap();
        let (mut socket, _) = listener.accept().unwrap();
        assert_eq!(next(&inbox), Next::Event(Event::Connected(1)));
        assert!(devices.opened(1));
        socket.set_write_timeout(Some(SOON)).unwrap();
        socket.write_all(&[7; 40_000]).unwrap();
        // Wait for a read to be queued, without taking it from the inbox.
        let until = Instant::now() + SOON;
        while devices.lock().links.get(&1).unwrap().queued == 0 {
            assert!(Instant::now() < until, "no bytes waited for the box");
            thread::yield_now();
        }
        devices.change_reach(reach(1, &[])).unwrap();
        assert!(!devices.took(1));
        let refusal = format!("The app may not reach 127.0.0.1:{port}");
        assert_eq!(next(&inbox), Next::Event(Event::Closed(1, Some(refusal))));
        assert_eq!(inbox.next(Some(Instant::now())), Next::Due);
        assert!(devices.closed(1));
        devices.finish(Instant::now() + SOON);
    }

    /// However slowly it asks.
    #[test]
    fn connections_the_app_never_hears_the_end_of_are_limited() {
        let (_listener, _, inbox, devices) = device();
        let connect = |id| {
            devices.lock().started = None;
            devices.connect(id, b"10.0.0.1", 80.0)
        };
        let most = limits::DEVICE_LINKS as u64;
        for id in 1..=most {
            connect(id).unwrap();
        }
        assert_eq!(
            connect(most + 1).unwrap_err().reason,
            "It had over 2000 connections to devices whose end it hadn't heard of"
        );
        // Each it hears of makes room.
        assert!(matches!(next(&inbox), Next::Event(Event::Closed(1, _))));
        assert!(devices.closed(1));
        connect(most + 1).unwrap();
        devices.finish(Instant::now());
    }

    #[test]
    fn a_panic_leaves_no_connection_and_tells_the_box() {
        let (listener, port, inbox, devices) = device();
        devices.connect(1, b"127.0.0.1", port.into()).unwrap();
        let (mut socket, _) = listener.accept().unwrap();
        assert_eq!(next(&inbox), Next::Event(Event::Connected(1)));
        socket.set_read_timeout(Some(SOON)).unwrap();
        socket.write_all(PANIC).unwrap();
        let failed = "The box program failed: as the test asked".into();
        assert_eq!(next(&inbox), Next::Event(Event::Failed(failed)));
        // Reset, or closed.
        assert!(matches!(socket.read(&mut [0]), Ok(0) | Err(_)));
        devices.finish(Instant::now() + SOON);
    }
}
