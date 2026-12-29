//! How Wasmtime runs the engine. The build compiles it with the same settings:
//! Wasmtime refuses code compiled with others.

use wasmtime::Config;

/// The machine's stack for the engine. What the engine compiles to takes up to
/// sixteen times what it takes of the stack in its memory, where it has a limit
/// of 512 KB: with this much, that limit is reached first and throws a
/// RangeError the app can catch. Only what is used takes memory.
pub const STACK: usize = 8 * 1024 * 1024;

pub fn config() -> Config {
    let mut config = Config::new();
    // What stops a box that takes too long, wherever it is.
    config.epoch_interruption(true);
    config.max_wasm_stack(STACK);
    // Not used, but Wasmtime wants it no smaller.
    config.async_stack_size(STACK);
    // Only for traces of WebAssembly functions, which nobody would read.
    config.generate_address_map(false);
    config
}
