//! When each service is asked for, on a clock that stands still while the
//! computer sleeps.
//!
//! Each service is asked for at the start of a minute-long round, then again
//! at 2 and 6 seconds, as answers are often lost on Wi-Fi. A HomePod's reach
//! the host for about half of the questions, so with one question a minute a
//! host that had just started went minutes without finding it.

use std::time::{Duration, Instant, SystemTime};

const ASK_AT: [Duration; 3] = [
    Duration::ZERO,
    Duration::from_secs(2),
    Duration::from_secs(6),
];
const ROUND: Duration = Duration::from_secs(60);

/// One service's place in its rounds.
pub(crate) struct Round {
    start: Duration,
    asked: usize,
}

impl Round {
    /// A round whose first question is due at once.
    pub fn starting(now: Duration) -> Self {
        Self {
            start: now,
            asked: 0,
        }
    }

    /// When the next question is due.
    pub fn due(&self) -> Duration {
        self.start + ASK_AT.get(self.asked).copied().unwrap_or(ROUND)
    }

    /// Counts the question that is due as asked. True when it starts a new
    /// round.
    pub fn ask(&mut self, now: Duration) -> bool {
        let starts = self.asked == ASK_AT.len();
        if starts {
            *self = Self::starting(now);
        }
        self.asked += 1;
        starts
    }
}

// The worker wakes at least this often, so a longer gap is sleep.
const LONGEST_STEP: Duration = Duration::from_secs(10);
const SLEPT: Duration = Duration::from_secs(30);

/// Time spent awake. Systems differ on whether their steady clock counts
/// sleep, so a step counts for no more than the longest the worker rests.
pub(crate) struct Clock {
    awake: Duration,
    steady: Instant,
    wall: SystemTime,
}

impl Clock {
    pub fn new(steady: Instant, wall: SystemTime) -> Self {
        Self {
            awake: Duration::ZERO,
            steady,
            wall,
        }
    }

    pub fn now(&self) -> Duration {
        self.awake
    }

    /// Moves on to the given instant. True when the computer slept since the
    /// last one.
    pub fn tick(&mut self, steady: Instant, wall: SystemTime) -> bool {
        self.awake += steady
            .saturating_duration_since(self.steady)
            .min(LONGEST_STEP);
        let passed = wall.duration_since(self.wall).unwrap_or_default();
        self.steady = steady;
        self.wall = wall;
        passed > SLEPT
    }
}
