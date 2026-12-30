//! A panic ends the thread it happens on and no more. That will do for a
//! thread that answers one request; without any of the others the manager
//! would go on half alive, so they end the whole program instead, and with it
//! everything it started.

use std::io;
use std::thread::{self, JoinHandle};

use crate::say;

/// Ends the program if it is dropped by a panic, which the standard hook has
/// reported by then. A thread holds one, or a closure that another thread
/// runs.
pub struct Vital;

impl Drop for Vital {
    fn drop(&mut self) {
        if thread::panicking() {
            let current = thread::current();
            let name = current.name().unwrap_or("unnamed");
            say!("the manager can't go on without its {name} thread; ending");
            std::process::exit(101);
        }
    }
}

/// Starts a thread the manager can't do without.
pub fn vital(name: &str, work: impl FnOnce() + Send + 'static) -> io::Result<JoinHandle<()>> {
    thread::Builder::new().name(name.into()).spawn(move || {
        let _vital = Vital;
        work();
    })
}

#[cfg(test)]
mod tests {
    use std::process::Command;

    use super::*;

    const PANIC: &str = "SANCTUM_TEST_PANIC";

    #[test]
    fn a_panic_on_a_vital_thread_ends_the_program() {
        // Run again as a program of its own, which the panic is to end.
        if std::env::var_os(PANIC).is_some() {
            let _ = vital("doomed", || panic!("on purpose")).unwrap().join();
            return;
        }
        let ran = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "--nocapture"])
            .arg("threads::tests::a_panic_on_a_vital_thread_ends_the_program")
            .env(PANIC, "1")
            .output()
            .unwrap();

        let said = String::from_utf8_lossy(&ran.stderr);
        assert_eq!(ran.status.code(), Some(101), "{said}");
        assert!(said.contains("on purpose"), "{said}");
        assert!(said.contains("its doomed thread"), "{said}");
    }
}
