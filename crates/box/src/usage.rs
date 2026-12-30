//! What a box uses, for the manager to ask at any time. The box's own thread
//! notes it, as only that thread can read its processor time: after each turn,
//! and now and then during a long one.

use std::sync::atomic::{AtomicU64, Ordering};

use sanctum_platform::clock;
use wasmtime::AsContext;

use crate::calls::Host;

#[derive(Default)]
pub struct Usage {
    memory_bytes: AtomicU64,
    processor_ms: AtomicU64,
}

impl Usage {
    /// Notes what the box on this thread uses now.
    pub fn note(&self, store: impl AsContext<Data = Host>) {
        let store = store.as_context();
        if let Some(memory) = store.data().memory {
            // What its limit is held to.
            let bytes = memory.data_size(&store) as u64;
            self.memory_bytes.store(bytes, Ordering::Relaxed);
        }
        if let Some(time) = clock::thread_time() {
            let ms = time.as_millis().try_into().unwrap_or(u64::MAX);
            self.processor_ms.store(ms, Ordering::Relaxed);
        }
    }

    /// The bytes of its memory, and the milliseconds a processor has worked for
    /// it since it started.
    pub fn read(&self) -> (u64, u64) {
        (
            self.memory_bytes.load(Ordering::Relaxed),
            self.processor_ms.load(Ordering::Relaxed),
        )
    }
}
