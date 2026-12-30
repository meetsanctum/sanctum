//! What a box uses, for the manager to ask at any time. The box's own thread
//! notes it, as only that thread can read its processor time: after each turn,
//! and now and then during a long one.

use std::sync::{Mutex, PoisonError};

use sanctum_platform::clock;
use wasmtime::AsContext;

use crate::calls::Host;

/// The bytes of a box's memory, and the milliseconds a processor has worked for
/// it since it started. Together, so that one is never told without the other.
#[derive(Default)]
pub struct Usage(Mutex<(u64, u64)>);

impl Usage {
    /// Notes what the box on this thread uses now. Not before it has its memory:
    /// Wasmtime also calls while it still sets that up.
    pub fn note(&self, store: impl AsContext<Data = Host>) {
        let store = store.as_context();
        let Some(memory) = store.data().memory else {
            return;
        };
        // What its limit is held to.
        let bytes = memory.data_size(&store) as u64;
        let time = clock::thread_time();
        let mut noted = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        noted.0 = bytes;
        if let Some(time) = time {
            noted.1 = time.as_millis().try_into().unwrap_or(u64::MAX);
        }
    }

    /// What was noted last, none of either before the first time.
    pub fn read(&self) -> (u64, u64) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
