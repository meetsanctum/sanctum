//! What this computer is called and runs.

use crate::sys;

/// The computer's name on its network, if the system says.
pub fn name() -> Option<String> {
    sys::host::name()
}

/// The name of the operating system.
pub fn system() -> &'static str {
    sys::host::SYSTEM
}
