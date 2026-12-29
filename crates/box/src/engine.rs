//! The JavaScript engine, compiled into this program, and the clock that lets
//! it be stopped.

use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::thread;
use std::time::Duration;

use wasmtime::{InstancePre, Result};

use crate::Vital;
use crate::calls::{self, Host};

/// How often a turn under way is looked at.
const TICK: Duration = Duration::from_millis(50);

/// The engine, ready to be started once for each box.
pub struct Engine {
    pub ready: InstancePre<Host>,
    pub ticks: Ticks,
}

impl Engine {
    pub fn load() -> Result<Self> {
        let (engine, module) = sanctum_platform::box_engine::load()?;
        let ready = calls::linker(&engine)?.instantiate_pre(&module)?;
        Ok(Self {
            ready,
            ticks: Ticks::start(engine)?,
        })
    }
}

/// Moves Wasmtime's clock while any box is in a turn, and rests otherwise.
pub struct Ticks(Arc<Shared>);

#[derive(Default)]
struct Shared {
    turns: Mutex<usize>,
    began: Condvar,
}

impl Ticks {
    fn start(engine: wasmtime::Engine) -> Result<Self> {
        let shared = Arc::new(Shared::default());
        let ticking = Arc::clone(&shared);
        thread::Builder::new().name("ticks".into()).spawn(move || {
            let _vital = Vital;
            loop {
                let turns = ticking.turns.lock().unwrap_or_else(PoisonError::into_inner);
                drop(ticking.began.wait_while(turns, |turns| *turns == 0));
                thread::sleep(TICK);
                engine.increment_epoch();
            }
        })?;
        Ok(Self(shared))
    }

    /// Keeps the clock going until what this returns is dropped.
    pub fn during_turn(&self) -> impl Drop + use<> {
        let turn = Turn(Arc::clone(&self.0));
        *turn.0.turns.lock().unwrap_or_else(PoisonError::into_inner) += 1;
        turn.0.began.notify_one();
        turn
    }
}

struct Turn(Arc<Shared>);

impl Drop for Turn {
    fn drop(&mut self) {
        *self.0.turns.lock().unwrap_or_else(PoisonError::into_inner) -= 1;
    }
}
