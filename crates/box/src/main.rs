//! The box program: see the library, which it runs with the real rule for what
//! is a device.

use std::process::ExitCode;

fn main() -> ExitCode {
    sanctum_box::main(sanctum_box::is_device)
}
