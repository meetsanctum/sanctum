//! Runs Sanctum apps sealed. Each gets a JavaScript engine of its own inside
//! WebAssembly, which reaches nothing but the calls this program gives it, and
//! has limits on its memory and its time. The manager starts one of these for a
//! group of apps, says on its standard input which to run, and reads on its
//! standard output what becomes of them. When the input closes, the manager
//! has gone or wants this to end.

#[cfg(not(panic = "unwind"))]
compile_error!("The box program needs panic unwinding to isolate worker failures");

mod boxes;
mod calls;
mod connection;
#[cfg(test)]
mod crashes;
mod database;
mod device_calls;
mod devices;
mod encryption;
mod ending;
mod engine;
#[cfg(test)]
mod faults;
mod inbox;
mod limits;
mod output;
mod package;
mod protocol;
mod reach;
mod sealed;
mod usage;
mod zones;

use std::io;
use std::process::{self, ExitCode};
use std::thread;
use std::time::{Duration, Instant};

use boxes::Boxes;
use engine::Engine;
use output::Output;
use protocol::Order;
use reach::IsDevice;
pub use reach::is_device;
use sanctum_platform::open_files;

/// What each app gets to stop once the input has closed.
const LAST_STOP: Duration = Duration::from_millis(1_500);
/// When the program ends after that, whatever still runs.
const LAST_EXIT: Duration = Duration::from_secs(3);

/// Held by a thread that every box depends on: should it panic, the program ends,
/// as boxes without a clock have no time limit.
struct Vital;

impl Drop for Vital {
    fn drop(&mut self) {
        if thread::panicking() {
            process::abort();
        }
    }
}

/// Runs the program, which connects apps only to what `is_device` says is one.
pub fn main(is_device: IsDevice) -> ExitCode {
    match run(is_device) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("sanctum-box can't run: {error}");
            ExitCode::FAILURE
        }
    }
}

fn run(is_device: IsDevice) -> Result<(), Box<dyn std::error::Error>> {
    if let Err(error) = open_files::allow(boxes::OPEN_FILES) {
        // Enough for most homes even so.
        eprintln!("Apps may fail to connect: {error}");
    }
    let engine = Engine::load().map_err(|error| format!("{error:#}"))?;
    let (output, writing) = Output::start(io::stdout())?;
    let boxes = Boxes::new(engine, output, is_device);
    let mut input = io::stdin().lock();
    loop {
        let order = match protocol::next_order(&mut input) {
            Ok(Some(order)) => order,
            Ok(None) => break,
            // As good as closed.
            Err(error) => {
                eprintln!("The orders can't be read: {error}");
                break;
            }
        };
        let done = order.and_then(|order| match order {
            Order::Start(app) => boxes.start(app),
            Order::Stop(stop) => {
                boxes.stop(stop);
                Ok(())
            }
            Order::Reach(change) => boxes.reach(change),
            Order::Usage { id } => boxes.usage(&id),
        });
        if let Err(refusal) = done {
            eprintln!("Refused an order: {refusal}");
        }
    }
    let exit = Instant::now() + LAST_EXIT;
    boxes.stop_all(LAST_STOP, LAST_EXIT);
    drop(boxes);
    // The last reports, unless nobody takes them.
    while !writing.is_finished() && Instant::now() < exit {
        thread::sleep(Duration::from_millis(5));
    }
    Ok(())
}
