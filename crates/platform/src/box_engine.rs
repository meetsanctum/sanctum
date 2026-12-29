//! The embedded JavaScript engine, compiled for this program's target.

use wasmtime::{Engine, Module, Result};

#[path = "box_engine_config.rs"]
mod config;

pub use config::STACK;

/// Loads only the engine compiled into this program, with its matching settings.
pub fn load() -> Result<(Engine, Module)> {
    const COMPILED: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/engine.cwasm"));
    let engine = Engine::new(&config::config())?;
    // SAFETY: the bytes are Wasmtime's output from this crate's build script,
    // embedded unchanged in this program, with the same configuration.
    let module = unsafe { Module::deserialize(&engine, COMPILED) }?;
    Ok((engine, module))
}
