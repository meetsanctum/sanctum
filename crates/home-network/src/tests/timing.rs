use std::time::{Duration, Instant, SystemTime};

use crate::access::{Access, Reach, State};
use crate::schedule::{Clock, Round};
use crate::supervise::wait_after;

fn seconds(seconds: u64) -> Duration {
    Duration::from_secs(seconds)
}

/// When the rounds that start at `started` ask, up to `until`.
fn asked(started: u64, until: u64) -> Vec<u64> {
    let mut round = Round::starting(seconds(started));
    let mut asked = Vec::new();
    while round.due() <= seconds(until) {
        let now = round.due();
        round.ask(now);
        asked.push(now.as_secs());
    }
    asked
}

#[test]
fn asks_three_times_each_minute_from_when_a_service_is_wanted() {
    assert_eq!(asked(0, 122), [0, 2, 6, 60, 62, 66, 120, 122]);
    assert_eq!(asked(59, 125), [59, 61, 65, 119, 121, 125]);
}

#[test]
fn says_when_a_round_begins_anew() {
    let mut round = Round::starting(Duration::ZERO);
    let anew: Vec<bool> = (0..5)
        .map(|_| {
            let now = round.due();
            round.ask(now)
        })
        .collect();
    assert_eq!(anew, [false, false, false, true, false]);
}

#[test]
fn counts_time_awake_and_notices_sleep() {
    let (steady, wall) = (Instant::now(), SystemTime::now());
    let mut clock = Clock::new(steady, wall);

    assert!(!clock.tick(steady + seconds(5), wall + seconds(5)));
    assert_eq!(clock.now(), seconds(5));
    // Asleep for an hour, by a steady clock that stands still.
    assert!(clock.tick(steady + seconds(6), wall + seconds(3_606)));
    assert_eq!(clock.now(), seconds(6));
    // And by one that counts it.
    assert!(clock.tick(steady + seconds(3_606), wall + seconds(7_206)));
    assert_eq!(clock.now(), seconds(16));
}

#[test]
fn says_blocked_only_once_refusals_have_lasted() {
    let mut access = Access::default();
    let mut now = Duration::ZERO;
    let mut tried = Vec::new();
    while now < seconds(90) {
        assert!(!access.take(now, Some(Reach::Refused)));
        let state = if now < seconds(10) {
            State::Open
        } else {
            State::Blocked
        };
        assert_eq!(access.state(), state, "at {now:?}");
        tried.push(now.as_secs());
        now = access.due();
    }
    // Soon at first, then calmly.
    assert_eq!(tried, [0, 1, 3, 7, 15, 31, 61]);

    assert!(access.take(now, Some(Reach::Sent)));
    assert_eq!(access.state(), State::Open);
    assert!(!access.take(now + seconds(60), Some(Reach::Sent)));
}

#[test]
fn says_nothing_of_a_refusal_that_ends_in_a_few_seconds() {
    let mut access = Access::default();
    for second in [0, 1, 3] {
        access.take(seconds(second), Some(Reach::Refused));
        assert_eq!(access.state(), State::Open);
    }
    assert!(access.take(seconds(7), Some(Reach::Sent)));
}

#[test]
fn does_not_take_a_computer_without_a_network_for_a_blocked_one() {
    let mut access = Access::default();
    access.take(seconds(0), Some(Reach::Refused));
    access.take(seconds(11), None);
    assert_eq!(access.state(), State::NoNetwork);
    // A network that fails in another way isn't refused either.
    access.take(seconds(20), Some(Reach::Failed));
    assert_eq!(access.state(), State::Open);
    // And a refusal after it starts counting anew.
    access.take(seconds(30), Some(Reach::Refused));
    assert_eq!(access.state(), State::Open);
}

#[test]
fn waits_longer_while_failures_go_on() {
    let mut wait = None;
    let mut waited = Vec::new();
    for _ in 0..8 {
        wait = Some(wait_after(wait, seconds(1)));
        waited.push(wait.unwrap().as_secs());
    }
    assert_eq!(waited, [1, 2, 4, 8, 16, 32, 60, 60]);
    // After running a while, a failure is a new one.
    assert_eq!(wait_after(wait, seconds(60)), seconds(1));
}

#[test]
fn only_a_message_that_went_says_the_network_is_there_again() {
    // A fresh worker, after one that had said it was refused.
    let mut access = Access::default();
    let mut said = State::Blocked;
    let second = Duration::from_secs(1);
    for (at, reach) in [(0, Reach::Refused), (1, Reach::Failed), (2, Reach::Refused)] {
        access.take(at * second, Some(reach));
        said = access.next_state(said, Some(reach));
        assert_eq!(said, State::Blocked, "after {reach:?} at {at} s");
    }
    access.take(3 * second, Some(Reach::Sent));
    assert_eq!(access.next_state(said, Some(Reach::Sent)), State::Open);
}
