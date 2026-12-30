//! Whether this computer's clock is right, and how long a thread has worked.

use std::time::Duration;

use crate::sys;

/// Whether the clock is kept right by a time server, as far as the system
/// knows: none where it doesn't say. Windows says so only to its own service.
pub fn synchronised() -> Option<bool> {
    sys::clock::synchronised()
}

/// The processor time the calling thread has used since it started.
pub fn thread_time() -> Option<Duration> {
    sys::clock::thread_time()
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use super::*;

    #[test]
    fn the_system_answers_without_extra_rights() {
        assert_eq!(synchronised().is_none(), cfg!(windows));
    }

    #[test]
    fn a_threads_time_goes_on_while_it_works_and_rests_while_it_sleeps() {
        let before = thread_time().unwrap();
        std::thread::sleep(Duration::from_millis(300));
        let slept = thread_time().unwrap() - before;
        let since = Instant::now();
        while thread_time().unwrap() < before + slept + Duration::from_millis(50) {
            assert!(since.elapsed() < Duration::from_secs(20));
        }

        assert!(slept < Duration::from_millis(150), "{slept:?}");
    }
}
