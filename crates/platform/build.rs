//! Compiles the engine from WebAssembly to the target's own code, so that the
//! program needs no compiler. `engine/build.sh` makes `engine.wasm`.

#[cfg(feature = "box-engine")]
use std::path::Path;
#[cfg(feature = "box-engine")]
use std::{env, fs, process, thread};

#[cfg(feature = "box-engine")]
#[path = "src/box_engine_config.rs"]
mod config;

#[cfg(not(feature = "box-engine"))]
fn main() {}

/// The compiler's stack. The main thread's has 1 MB on Windows, too little for
/// a compiler that isn't optimised itself.
#[cfg(feature = "box-engine")]
const STACK: usize = 32 * 1024 * 1024;

#[cfg(feature = "box-engine")]
fn main() {
    let compiling = thread::Builder::new().stack_size(STACK).spawn(compile);
    if compiling.expect("a thread starts").join().is_err() {
        // It has said why.
        process::exit(1);
    }
}

#[cfg(feature = "box-engine")]
fn compile() {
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
