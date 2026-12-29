//! The JavaScript engine, compiled into this program, and the clock that lets
//! it be stopped.

use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::thread;
use std::time::Duration;

use wasmtime::{InstancePre, Module, Result};

use crate::calls::{self, Host};
use crate::{Vital, config};

/// How often a turn under way is looked at.
const TICK: Duration = Duration::from_millis(50);

/// The engine, ready to be started once for each box.
pub struct Engine {
    pub ready: InstancePre<Host>,
    pub ticks: Ticks,
}

impl Engine {
    pub fn load() -> Result<Self> {
        let engine = wasmtime::Engine::new(&config::config())?;
        let module = compiled(&engine)?;
        let ready = calls::linker(&engine)?.instantiate_pre(&module)?;
        Ok(Self {
            ready,
            ticks: Ticks::start(engine)?,
        })
    }
}

#[allow(unsafe_code)]
fn compiled(engine: &wasmtime::Engine) -> Result<Module> {
    const COMPILED: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/engine.cwasm"));
    // SAFETY: this must be what Wasmtime compiled, unchanged. build.rs did, and
    // it has been part of this program since.
    unsafe { Module::deserialize(engine, COMPILED) }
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
