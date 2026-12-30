//! Keeps a worker going. Both it and the mDNS library's thread read what any
//! device on the network sends: should either fail, a fresh worker with a
//! fresh daemon takes over, after a wait that grows while the failures go on.

use std::panic::{self, AssertUnwindSafe};
use std::sync::Arc;
use std::time::{Duration, Instant};

use flume::{Receiver, RecvTimeoutError};

use crate::schedule::Clock;
use crate::worker::{Command, Config, Ended, Worker};
use crate::{Log, Shared};

const FIRST_WAIT: Duration = Duration::from_secs(1);
const LONGEST_WAIT: Duration = Duration::from_secs(60);
// After running this long, a failure is a new one.
const STEADY: Duration = Duration::from_secs(60);

pub(crate) fn run(
    first: Worker,
    shared: Arc<Shared>,
    log: Log,
    config: Arc<Config>,
    commands: Receiver<Command>,
    // Sightings keep this clock's timestamps when a worker is replaced.
    mut clock: Clock,
) {
    let mut next = Some(first);
    let mut wait = None;
    // The name the next worker takes over, and whether it was announced.
    let mut carried = None;
    let mut asked_again = None;
    loop {
        let started = Instant::now();
        // Caught, so that this thread's own failure is noticed too.
        let ended = panic::catch_unwind(AssertUnwindSafe(|| {
            let worker = match next.take() {
                Some(worker) => worker,
                None => {
                    let mut worker =
                        Worker::new(shared.clone(), log.clone(), config.clone(), clock.now())?;
                    if let Some((name, announced)) = carried.take() {
                        worker.carry_on(name, announced);
                    }
                    worker.asked_again = asked_again;
                    worker
                }
            };
            mdns_sd::Result::Ok(worker.run(&commands, &mut clock))
        }));
        if shared.lock().closed {
            return;
        }
        let what = match ended {
            Ok(Ok(Ended::Stopped)) => return,
            // Not failures: the next one starts at once, and probes for the
            // name.
            Ok(Ok(Ended::Joined(name) | Ended::Renamed(name))) => {
                carried = Some((name, false));
                continue;
            }
            Ok(Ok(Ended::Contested(name, at))) => {
                (carried, asked_again) = (Some((name, false)), Some(at));
                continue;
            }
            // With a wait that grows, as for a failure, while it goes on: the
            // announcement stays listed meanwhile, as no goodbye was sent.
            Ok(Ok(Ended::Flooded(name, announced))) => {
                carried = Some((name, announced));
                "the network sends more records than a home has".to_string()
            }
            Ok(Ok(Ended::LibraryGone)) => "the library stopped".to_string(),
            Ok(Err(error)) => format!("can't start: {error}"),
            Err(_) => "finding and announcing failed".to_string(),
        };
        let pause = wait_after(wait, started.elapsed());
        wait = Some(pause);
        log(&format!(
            "mDNS: {what}; starting again in {} s",
            pause.as_secs()
        ));
        recover(&shared);
        if stopped_within(&commands, pause) {
            return;
        }
    }
}

/// How long to wait after a failure, given the wait before the last start and
/// how long that start ran.
pub(crate) fn wait_after(before: Option<Duration>, ran: Duration) -> Duration {
    match before {
        Some(before) if ran < STEADY => (before * 2).min(LONGEST_WAIT),
        _ => FIRST_WAIT,
    }
}

// A failure while the book was held may have left it half changed: it starts
// over as a new run, so the core takes everything afresh.
fn recover(shared: &Shared) {
    if shared.inner.is_poisoned() {
        shared.inner.clear_poison();
        let mut inner = shared.lock();
        inner.book = inner.book.afresh();
        shared.news.notify_all();
    }
}

// Waits, unless told to stop. What else is asked meanwhile is kept in what's
// shared, which the next worker reads.
fn stopped_within(commands: &Receiver<Command>, wait: Duration) -> bool {
    let until = Instant::now() + wait;
    loop {
        match commands.recv_timeout(until.saturating_duration_since(Instant::now())) {
            Ok(Command::Stop) | Err(RecvTimeoutError::Disconnected) => return true,
            Ok(Command::Want { .. } | Command::Report { .. }) => {}
            Err(RecvTimeoutError::Timeout) => return false,
        }
    }
}
