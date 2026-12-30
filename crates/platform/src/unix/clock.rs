use std::time::Duration;

/// The error the kernel assumes of a clock nobody has set for long.
const UNSYNCHRONISED_MICROS: i64 = 16_000_000;

pub fn synchronised() -> Option<bool> {
    // SAFETY: timex is plain numbers, for which zero is a value.
    let mut state: libc::timex = unsafe { std::mem::zeroed() };
    // SAFETY: with no mode set this only reads, into the local.
    if unsafe { libc::ntp_adjtime(&mut state) } < 0 {
        return None;
    }
    #[allow(clippy::useless_conversion)] // It is an i32 on some systems.
    Some(is_synchronised(state.maxerror.into(), state.status))
}

fn is_synchronised(max_error_micros: i64, status: i32) -> bool {
    // macOS starts with a small error and only the flag to say that nobody has
    // set the clock. On Linux a time service may set the flag for another
    // reason, to keep the kernel from writing the hardware's clock.
    let unset = cfg!(target_os = "macos") && status & libc::STA_UNSYNC != 0;
    !unset && max_error_micros < UNSYNCHRONISED_MICROS
}

pub fn thread_time() -> Option<Duration> {
    let mut time = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    // SAFETY: only the local is written to.
    if unsafe { libc::clock_gettime(libc::CLOCK_THREAD_CPUTIME_ID, &mut time) } != 0 {
        return None;
    }
    Some(Duration::new(
        time.tv_sec.try_into().ok()?,
        time.tv_nsec.try_into().ok()?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_clock_counts_as_right_while_its_error_is_under_16_seconds() {
        assert!(is_synchronised(351_500, 0));
        assert!(!is_synchronised(16_000_000, 0));
        assert_eq!(
            is_synchronised(500_000, libc::STA_UNSYNC),
            !cfg!(target_os = "macos")
        );
    }
}
