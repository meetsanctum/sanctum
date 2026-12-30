//! The box program for tests, whose devices are on this computer: to it,
//! loopback is a device's address. This rule is only here, so no order, app or
//! environment can bring it into the real program, which doesn't hold it.

use std::process::ExitCode;

fn main() -> ExitCode {
    sanctum_box::main(|address| address.is_loopback() || sanctum_box::is_device(address))
}
