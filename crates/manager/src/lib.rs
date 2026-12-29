//! Sanctum's manager: it runs the core and the two programs apps run in, one
//! of high priority and one in the background, without containers, and answers
//! the core on a local socket.

mod api;
mod folders;
mod groups;
mod keep;
mod logs;
mod run;
mod server;
mod state;
mod threads;

pub use groups::{App, AppEvent, Priority};
pub use run::{Handle, Manager, Settings, Timing};
pub use threads::{Vital, vital};

/// Says what the manager does, on standard error.
macro_rules! say {
    ($($what:tt)*) => {
        eprintln!("sanctum: {}", format_args!($($what)*))
    };
}
pub(crate) use say;
