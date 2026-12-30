//! One box: an app's bundle in an engine of its own, from its first line to
//! its end.

use std::convert::Infallible;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use wasmtime::{Store, Trap, TypedFunc, UpdateDeadline};

use crate::calls::Host;
use crate::connection::Connections;
use crate::devices::Devices;
use crate::ending::Ending;
use crate::engine::Engine;
use crate::inbox::{Event, Inbox, Next};
use crate::limits;
use crate::output::Output;
use crate::protocol::Start;

/// Runs an app until it is over, and answers how it ended.
pub fn run(
    engine: &Engine,
    start: Start,
    output: &Output,
    inbox: &Arc<Inbox>,
    devices: &Arc<Devices>,
) -> Ending {
    // Dropped last, after the engine and its memory, also in a panic.
    let around = Around {
        inbox: Arc::clone(inbox),
        connections: Arc::default(),
        devices: Arc::clone(devices),
    };
    let sealed = Sealed::new(engine, start, output, &around);
    match sealed.and_then(|mut sealed| sealed.live()) {
        Err(ending) => ending,
    }
}

/// What is around a box, and ends with it.
struct Around {
    inbox: Arc<Inbox>,
    connections: Arc<Connections>,
    devices: Arc<Devices>,
}

impl Drop for Around {
    fn drop(&mut self) {
        self.inbox.close();
        // Side by side, so both together have this long.
        let until = Instant::now() + limits::LAST_WRITES;
        self.devices.close_all(until);
        self.connections.finish(limits::LAST_WRITES);
        self.devices.finish(until);
    }
}

struct Sealed<'a> {
    engine: &'a Engine,
    store: Store<Host>,
    bundle: Vec<u8>,
    initialize: TypedFunc<(), ()>,
    start: TypedFunc<u32, i32>,
    deliver: TypedFunc<(i32, f64, i32), ()>,
}

impl<'a> Sealed<'a> {
    /// Reads the app's package and gives it an engine, which hasn't run yet.
    fn new(
        engine: &'a Engine,
        start: Start,
        output: &Output,
        around: &Around,
    ) -> Result<Self, Ending> {
        let bundle = read(&start.package, "dist/box.js", limits::BUNDLE_BYTES)?;
        let manifest = read(&start.package, "sanctum-app.json", limits::MANIFEST_BYTES)?;
        let output = output.of(&start.id);
        let host = Host::new(
            start,
            manifest,
            output,
            Arc::clone(&around.inbox),
            Arc::clone(&around.connections),
            Arc::clone(&around.devices),
        );
        let mut store = Store::new(engine.ready.module().engine(), host);
        store.limiter(|host| host);
        // Called at each tick of the clock while the engine works.
        store.epoch_deadline_callback(|state| {
            state.data().check_time()?;
            Ok(UpdateDeadline::Continue(1))
        });
        let instance = engine.ready.instantiate(&mut store).map_err(ending)?;
        store.data_mut().memory = instance.get_memory(&mut store, "memory");
        Ok(Self {
            engine,
            bundle,
            initialize: instance
                .get_typed_func(&mut store, "_initialize")
                .map_err(ending)?,
            start: instance
                .get_typed_func(&mut store, "start")
                .map_err(ending)?,
            deliver: instance
                .get_typed_func(&mut store, "deliver")
                .map_err(ending)?,
            store,
        })
    }

    /// Runs the bundle, then hands over events for as long as the box lives.
    fn live(&mut self) -> Result<Infallible, Ending> {
        let (initialize, start) = (self.initialize.clone(), self.start.clone());
        let bundle = std::mem::take(&mut self.bundle);
        let length = bundle.len() as u32;
        self.store.data_mut().answer = bundle;
        let listens = self.turn(limits::LOAD, |store| {
            initialize.call(&mut *store, ())?;
            start.call(store, length)
        })?;
        if listens == 0 {
            return Err(Ending::failed("Its bundle doesn't listen for events"));
        }
        let host = self.store.data();
        host.output.started();
        let inbox = Arc::clone(&host.inbox);
        loop {
            match inbox.next(self.store.data().timers.next()) {
                Next::Event(event) => self.event(event)?,
                Next::Due => {
                    if let Some(timer) = self.store.data_mut().timers.pop() {
                        self.deliver(TIMER, timer, None)?;
                    }
                }
                Next::MustEnd => return Err(Ending::stopped_late()),
            }
        }
    }

    fn event(&mut self, event: Event) -> Result<(), Ending> {
        let host = self.store.data_mut();
        match event {
            Event::Connected(id) if host.opened(id) => self.deliver(CONNECTED, id, None),
            Event::Data(id, bytes) if host.takes(id) => self.deliver(DATA, id, Some(bytes)),
            Event::Closed(id, error) if host.closed(id) => {
                self.deliver(CLOSED, id, error.map(String::into_bytes))
            }
            Event::Stop(within_ms) => self.deliver(STOP, within_ms, None),
            Event::Failed(reason) => Err(Ending::failed(reason)),
            // The box had closed that connection.
            _ => Ok(()),
        }
    }

    fn deliver(&mut self, kind: i32, number: u64, with: Option<Vec<u8>>) -> Result<(), Ending> {
        let deliver = self.deliver.clone();
        let length = with.as_ref().map_or(-1, |bytes| bytes.len() as i32);
        self.store.data_mut().answer = with.unwrap_or_default();
        self.turn(limits::TURN, |store| {
            deliver.call(store, (kind, number as f64, length))
        })
    }

    /// Lets the engine work for at most `limit`, then sends what it wrote.
    fn turn<T>(
        &mut self,
        limit: Duration,
        work: impl FnOnce(&mut Store<Host>) -> wasmtime::Result<T>,
    ) -> Result<T, Ending> {
        let ticking = self.engine.ticks.during_turn();
        self.store.data_mut().deadline = Some((Instant::now() + limit, limit));
        let done = work(&mut self.store).map_err(ending)?;
        drop(ticking);
        self.store.data_mut().send_written();
        Ok(done)
    }
}

// The kinds of event, as the engine's shim counts them.
const CONNECTED: i32 = 0;
const DATA: i32 = 1;
const CLOSED: i32 = 2;
const TIMER: i32 = 3;
const STOP: i32 = 4;

/// What stopped the engine: an ending of ours, or something Wasmtime caught.
fn ending(error: wasmtime::Error) -> Ending {
    match error.downcast::<Ending>() {
        Ok(ending) => ending,
        Err(error) => match error.downcast_ref::<Trap>() {
            Some(Trap::StackOverflow) => Ending::failed("Its calls went too deep"),
            Some(trap) => Ending::failed(format!("Its engine crashed: {trap}")),
            None => Ending::failed(format!("Its engine failed: {error:#}")),
        },
    }
}

/// Reads a file of an app's package, which the app's maker packed: a link in
/// it that leads out of the package would hand the app someone else's file.
fn read(package: &Path, name: &str, limit: u64) -> Result<Vec<u8>, Ending> {
    let failed = |error: io::Error| Ending::failed(format!("Its package's {name}: {error}"));
    let package = package.canonicalize().map_err(failed)?;
    let path = package.join(name).canonicalize().map_err(failed)?;
    if !path.starts_with(&package) {
        return Err(Ending::failed(format!(
            "Its {name} leads out of its package"
        )));
    }
    // Before opening it: opening a pipe would wait for its other end.
    if !fs::metadata(&path).map_err(failed)?.is_file() {
        return Err(Ending::failed(format!("Its {name} isn't a file")));
    }
    let mut bytes = Vec::new();
    File::open(&path)
        .and_then(|file| file.take(limit + 1).read_to_end(&mut bytes))
        .map_err(failed)?;
    if bytes.len() as u64 > limit {
        let limit = limit / 1024 / 1024;
        return Err(Ending::failed(format!("Its {name} is over {limit} MB")));
    }
    Ok(bytes)
}
