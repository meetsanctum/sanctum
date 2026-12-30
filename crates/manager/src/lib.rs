//! Sanctum's manager: it runs the core and the two programs apps run in, one
//! of high priority and one in the background, without containers, and answers
//! the core on a local socket.

mod api;
mod apps;
mod audit;
mod certificate;
mod discovery;
mod files;
mod folders;
mod groups;
mod keep;
mod logs;
mod packages;
mod run;
mod server;
mod state;
mod threads;

use std::fmt;
use std::io::{self, Write};

pub use audit::{Entry, Outcome};
pub use discovery::Network;
pub use groups::{App, AppEvent, Priority};
pub use run::{Handle, Manager, Settings, Timing};
pub use threads::{Vital, vital};

/// Says what the manager does, on standard error. Whoever read it may be gone,
/// as `tee` is once Ctrl-C has ended it: a write that fails is left at that,
/// where `eprintln!` would panic and end the manager.
pub fn tell(what: fmt::Arguments<'_>) {
    let _ = writeln!(io::stderr().lock(), "sanctum: {what}");
}

/// [`tell`], formatted as `eprintln!` is.
macro_rules! say {
    ($($what:tt)*) => {
        crate::tell(format_args!($($what)*))
    };
}
pub(crate) use say;
