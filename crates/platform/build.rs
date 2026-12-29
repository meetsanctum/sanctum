//! Compiles the engine from WebAssembly to the target's own code, so that the
//! program needs no compiler. `engine/build.sh` makes `engine.wasm`.

#[cfg(feature = "box-engine")]
use std::path::Path;
#[cfg(feature = "box-engine")]
use std::{env, fs};

#[cfg(feature = "box-engine")]
#[path = "src/box_engine_config.rs"]
mod config;

#[cfg(not(feature = "box-engine"))]
fn main() {}

#[cfg(feature = "box-engine")]
fn main() {
    println!("cargo::rerun-if-changed=engine/engine.wasm");
    println!("cargo::rerun-if-changed=src/box_engine_config.rs");
    let mut config = config::config();
    config.cranelift_opt_level(wasmtime::OptLevel::SpeedAndSize);
    // Named even when it is this computer: without a name the code would use
    // whatever else this computer's processor can do.
    config
        .target(&env::var("TARGET").expect("cargo says the target"))
        .expect("Wasmtime knows the target");
    let engine = wasmtime::Engine::new(&config).expect("the configuration is valid");
    let wasm = fs::read("engine/engine.wasm").expect("engine.wasm is readable");
    let compiled = engine
        .precompile_module(&wasm)
        .expect("engine.wasm compiles");
    let folder = env::var_os("OUT_DIR").expect("cargo says where to write");
    fs::write(Path::new(&folder).join("engine.cwasm"), compiled).expect("the output is writable");
}
