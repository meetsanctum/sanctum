//! The boxes of one program, each on a thread of its own.

use std::collections::HashMap;
use std::panic::{self, AssertUnwindSafe};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use crate::devices::Devices;
use crate::ending::Ending;
use crate::engine::Engine;
use crate::inbox::Inbox;
use crate::limits;
use crate::output::Output;
use crate::protocol::{ReachOf, Start, Stop};
use crate::reach::{IsDevice, Reach};
use crate::sealed;
use crate::usage::Usage;

/// The most boxes in one program.
const BOXES: usize = 64;
/// The files the program has open when every box has its database and all the
/// connections it may, and some to spare: its input and output, the packages
/// being read, and what connections that just ended haven't let go of yet.
/// macOS starts programs with 256.
pub const OPEN_FILES: u32 = (BOXES
    * (limits::CONNECTIONS * limits::CONNECTION_FILES
        + limits::DEVICE_CONNECTIONS
        + limits::DEVICE_FILES
        + limits::DATABASE_FILES)
    + 256) as u32;
/// The stack of a box's thread: the engine's, and room for the calls it makes.
const STACK: usize = sanctum_platform::box_engine::STACK + 512 * 1024;

pub struct Boxes(Arc<Shared>);

/// What reaches a box from outside its thread.
struct Running {
    inbox: Arc<Inbox>,
    devices: Arc<Devices>,
    usage: Arc<Usage>,
}

struct Shared {
    engine: Engine,
    output: Output,
    is_device: IsDevice,
    running: Mutex<HashMap<String, Running>>,
    ended: Condvar,
}

impl Running {
    fn new(is_device: IsDevice, reach: Option<Reach>) -> Self {
        let inbox = Arc::default();
        let devices = Arc::new(Devices::new(is_device, Arc::clone(&inbox), reach));
        let usage = Arc::default();
        Self {
            inbox,
            devices,
            usage,
        }
    }
}

impl Boxes {
    pub fn new(engine: Engine, output: Output, is_device: IsDevice) -> Self {
        Self(Arc::new(Shared {
            engine,
            output,
            is_device,
            running: Mutex::default(),
            ended: Condvar::new(),
        }))
    }

    /// Starts an app. What becomes of it goes to the output.
    pub fn start(&self, mut app: Start) -> Result<(), String> {
        let id = app.id.clone();
        let reach = app.reach.take();
        let count = reach.as_ref().map(|reach| reach.count);
        let this = Running::new(self.0.is_device, reach);
        let (inbox, devices) = (Arc::clone(&this.inbox), Arc::clone(&this.devices));
        let usage = Arc::clone(&this.usage);
        {
            let mut running = self.0.lock();
            // Not reported as ended, which would say that the one running is.
            if running.contains_key(&id) {
                return Err(format!("{id} runs already"));
            }
            if running.len() >= BOXES {
                let reason = format!("Its program runs {BOXES} apps already");
                self.0.output.ended(&id, Ending::at_fault(reason));
                return Ok(());
            }
            running.insert(id.clone(), this);
            // Here, so that it comes before what the next order brings.
            if let Some(count) = count {
                self.0.output.reaches(&id, count);
            }
        }
        let shared = Arc::clone(&self.0);
        let thread = thread::Builder::new()
            .name("box".into())
            .stack_size(STACK)
            .spawn(move || {
                let id = app.id.clone();
                // A mistake of this program's own ends the box it happened in.
                // Everything of that box goes with it; what boxes share is
                // whole after every step, also where a lock was held.
                let ran = panic::catch_unwind(AssertUnwindSafe(|| {
                    let (engine, output) = (&shared.engine, &shared.output);
                    sealed::run(engine, app, output, &inbox, &devices, &usage)
                }));
                let ending = ran.unwrap_or_else(|panic| Ending::panicked(&*panic));
                shared.over(&id, ending);
            });
        if let Err(error) = thread {
            self.0
                .over(&id, Ending::at_fault(format!("No thread for it: {error}")));
        }
        Ok(())
    }

    /// Stops an app. One that has ended meanwhile has said so.
    pub fn stop(&self, stop: Stop) {
        if let Some(running) = self.0.lock().get(&stop.id) {
            running
                .inbox
                .stop(Duration::from_millis(stop.within_ms.into()));
        }
    }

    /// Changes what an app may reach, and reports once that holds. One that has
    /// ended meanwhile has said so, and reaches nothing.
    pub fn reach(&self, change: ReachOf) -> Result<(), String> {
        // Held until it is reported, so that no report comes after the box's end.
        let running = self.0.lock();
        let Some(app) = running.get(&change.id) else {
            return Ok(());
        };
        let count = change.reach.count;
        app.devices.change_reach(change.reach)?;
        self.0.output.reaches(&change.id, count);
        Ok(())
    }

    /// Reports what an app uses.
    pub fn usage(&self, id: &str) -> Result<(), String> {
        // Under the lock, so that nothing is said of an app that has ended.
        let running = self.0.lock();
        let app = running.get(id).ok_or(format!("{id} isn't running"))?;
        self.0.output.usage(id, app.usage.read());
        Ok(())
    }

    /// Stops every app, and waits at most `limit` for them.
    pub fn stop_all(&self, within: Duration, limit: Duration) {
        let running = self.0.lock();
        for app in running.values() {
            app.inbox.stop(within);
        }
        let _ = self
            .0
            .ended
            .wait_timeout_while(running, limit, |running| !running.is_empty());
    }
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Running>> {
        self.running.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn over(&self, id: &str, ending: Ending) {
        let mut running = self.lock();
        running.remove(id);
        // Under the lock, so that a new start of the app reports after it.
        self.output.ended(id, ending);
        self.ended.notify_all();
    }
}

#[cfg(test)]
mod tests {
    use std::io::{self, BufRead, BufReader};
    use std::path::Path;
    use std::sync::mpsc;
    use std::time::Instant;

    use super::*;

    fn start(folder: &Path, id: &str, bundle: &str) -> Start {
        let package = folder.join(id);
        std::fs::create_dir_all(package.join("dist")).unwrap();
        std::fs::write(package.join("sanctum-app.json"), "{}").unwrap();
        std::fs::write(package.join("dist/box.js"), bundle).unwrap();
        Start {
            id: id.into(),
            package,
            core: folder.join("core.sock"),
            memory_mb: 64,
            reach: None,
            data: None,
            data_mb: None,
        }
    }

    #[test]
    fn a_panic_ends_its_own_box_and_no_other() {
        let folder = std::env::temp_dir().join(format!("box-panic-{}", std::process::id()));
        let (reader, writer) = io::pipe().unwrap();
        let (output, writing) = Output::start(writer).unwrap();
        let boxes = Boxes::new(Engine::load().unwrap(), output, |_| false);
        let (said, lines) = mpsc::channel();
        thread::spawn(move || {
            for line in BufReader::new(reader).lines().map_while(Result::ok) {
                let _ = said.send(line);
            }
        });
        let hears = |what: &str| {
            let line = lines.recv_timeout(Duration::from_secs(19)).unwrap();
            assert_eq!(line, what);
        };

        let steady = "const box = sanctumBox; box.listen((event) => box.end(0, event.type));";
        boxes.start(start(&folder, "steady", steady)).unwrap();
        hears(r#"{"started":{"id":"steady"}}"#);
        // In a call of the engine's, which has the engine's frames above it.
        let panics = format!(
            "const box = sanctumBox; box.listen(() => {{ try {{ box.log('{}'); }} catch {{}} }});
             box.setTimer(0);",
            crate::calls::PANIC
        );
        // The same app again: nothing of the first is in its way.
        for _ in 0..2 {
            boxes.start(start(&folder, "panics", &panics)).unwrap();
            hears(r#"{"started":{"id":"panics"}}"#);
            hears(concat!(
                r#"{"ended":{"id":"panics","code":1,"#,
                r#""reason":"The box program failed: as the test asked","cause":"program"}}"#
            ));
        }
        boxes.stop(Stop {
            id: "steady".into(),
            within_ms: 1_000,
        });
        hears(r#"{"ended":{"id":"steady","code":0,"reason":"stop","cause":"app"}}"#);

        let since = Instant::now();
        boxes.stop_all(Duration::ZERO, Duration::from_secs(5));
        assert!(since.elapsed() < Duration::from_secs(5));
        drop(boxes);
        writing.join().unwrap();
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_boxs_processor_time_is_never_told_without_its_memory() {
        let folder = std::env::temp_dir().join(format!("box-usage-{}", std::process::id()));
        let app = start(&folder, "works", "for (;;);");
        let (output, writing) = Output::start(io::sink()).unwrap();
        let this = Running::new(|_| false, None);
        let (inbox, devices) = (Arc::clone(&this.inbox), Arc::clone(&this.devices));
        let usage = Arc::clone(&this.usage);
        let engine = Engine::load().unwrap();
        let running = thread::Builder::new()
            .stack_size(STACK)
            .spawn(move || {
                // Enough for the coarsest clock to show from the first look on.
                while sanctum_platform::clock::thread_time().unwrap() < Duration::from_millis(50) {}
                sealed::run(&engine, app, &output, &inbox, &devices, &usage)
            })
            .unwrap();

        let since = Instant::now();
        let first = loop {
            let used = this.usage.read();
            if used != (0, 0) {
                break used;
            }
            assert!(since.elapsed() < Duration::from_secs(14));
        };
        this.inbox.stop(Duration::ZERO);
        running.join().unwrap();
        writing.join().unwrap();
        std::fs::remove_dir_all(folder).unwrap();

        assert!(first.0 > 0 && first.1 >= 50, "{first:?}");
    }
}
