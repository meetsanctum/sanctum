//! What waits for a box: events from its connections and from the manager.

use std::collections::VecDeque;
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use crate::limits;

/// How many events wait before a connection stops reading.
const ROOM: usize = 32;

#[derive(Debug, PartialEq)]
pub enum Event {
    /// Open, and for one to a device, from which address of this computer.
    Connected(u64, Option<String>),
    Data(u64, Vec<u8>),
    Closed(u64, Option<String>),
    Stop(u64),
    /// The program can't go on with the box's connections.
    Failed(String),
}

/// What a box does next.
#[derive(Debug, PartialEq)]
pub enum Next {
    Event(Event),
    /// The time it gave has come, and nothing arrived before it.
    Due,
    /// It was to stop, and is still here.
    MustEnd,
}

#[derive(Default)]
pub struct Inbox {
    state: Mutex<State>,
    arrived: Condvar,
    has_room: Condvar,
}

#[derive(Default)]
struct State {
    /// With when each arrived.
    events: VecDeque<(Instant, Event)>,
    /// Those of connections to devices, apart so that none holds up the core's.
    devices: VecDeque<(Instant, Event)>,
    must_end: Option<Instant>,
    is_over: bool,
}

impl State {
    /// Takes the event that arrived first, unless `due` came before it.
    fn pop(&mut self, due: Option<Instant>) -> Option<Event> {
        let arrived = |events: &VecDeque<(Instant, Event)>| events.front().map(|(at, _)| *at);
        let next = match (arrived(&self.events), arrived(&self.devices)) {
            (Some(event), Some(device)) if device < event => &mut self.devices,
            (None, Some(_)) => &mut self.devices,
            _ => &mut self.events,
        };
        next.pop_front_if(|(arrived, _)| due.is_none_or(|due| *arrived <= due))
            .map(|(_, event)| event)
    }
}

impl Inbox {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Adds an event once there is room. Answers whether anyone will take it.
    pub fn push(&self, event: Event) -> bool {
        let mut state = self
            .has_room
            .wait_while(self.lock(), |state| {
                state.events.len() >= ROOM && !state.is_over
            })
            .unwrap_or_else(PoisonError::into_inner);
        if state.is_over {
            return false;
        }
        state.events.push_back((Instant::now(), event));
        self.arrived.notify_one();
        true
    }

    /// Adds an event of a connection to a device, without waiting: whoever
    /// reads from devices keeps what waits here small.
    pub fn push_device(&self, event: Event) {
        let mut state = self.lock();
        if !state.is_over {
            state.devices.push_back((Instant::now(), event));
            self.arrived.notify_one();
        }
    }

    /// Takes back every event of a connection to a device.
    pub fn forget_device(&self, connection: u64) {
        self.lock().devices.retain(|(_, event)| {
            !matches!(event, Event::Connected(id, _) | Event::Data(id, _) | Event::Closed(id, _)
                if *id == connection)
        });
    }

    /// Tells the box to stop. It is ended soon after `within` if it is still
    /// here. The first time it hears the event; later ones only shorten it.
    pub fn stop(&self, within: Duration) {
        let mut state = self.lock();
        let now = Instant::now();
        let must_end = now + within + limits::STOP_GRACE;
        match state.must_end {
            Some(earlier) => state.must_end = Some(earlier.min(must_end)),
            None => {
                state.must_end = Some(must_end);
                let ms = within.as_millis().try_into().unwrap_or(u64::MAX);
                // Without waiting for room: whoever stops a box never waits.
                state.events.push_back((now, Event::Stop(ms)));
            }
        }
        self.arrived.notify_one();
    }

    /// Whether the time for stopping has run out.
    pub fn must_end(&self) -> bool {
        self.lock()
            .must_end
            .is_some_and(|must_end| Instant::now() >= must_end)
    }

    /// Waits for what comes first: an event, or the time `due`.
    pub fn next(&self, due: Option<Instant>) -> Next {
        let mut state = self.lock();
        loop {
            let now = Instant::now();
            if state.must_end.is_some_and(|must_end| now >= must_end) {
                return Next::MustEnd;
            }
            if let Some(event) = state.pop(due) {
                self.has_room.notify_one();
                return Next::Event(event);
            }
            if due.is_some_and(|due| now >= due) {
                return Next::Due;
            }
            let until = [due, state.must_end].into_iter().flatten().min();
            state = match until {
                None => self
                    .arrived
                    .wait(state)
                    .unwrap_or_else(PoisonError::into_inner),
                Some(until) => {
                    self.arrived
                        .wait_timeout(state, until.saturating_duration_since(now))
                        .unwrap_or_else(PoisonError::into_inner)
                        .0
                }
            };
        }
    }

    /// Nobody takes events any more: those waiting to add one give up.
    pub fn close(&self) {
        let mut state = self.lock();
        state.is_over = true;
        state.events.clear();
        state.devices.clear();
        self.has_room.notify_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_arrived_first_comes_first() {
        let inbox = Inbox::default();
        assert!(inbox.push(Event::Connected(1, None)));
        let due = Instant::now();
        std::thread::sleep(Duration::from_millis(2));
        assert!(inbox.push(Event::Connected(2, None)));

        assert_eq!(
            inbox.next(Some(due)),
            Next::Event(Event::Connected(1, None))
        );
        assert_eq!(inbox.next(Some(due)), Next::Due);
        assert_eq!(inbox.next(None), Next::Event(Event::Connected(2, None)));
    }

    #[test]
    fn a_full_inbox_holds_up_who_adds_until_the_box_is_over() {
        let inbox = Inbox::default();
        std::thread::scope(|scope| {
            let adding = scope.spawn(|| {
                (0..)
                    .take_while(|id| inbox.push(Event::Connected(*id, None)))
                    .count()
            });
            while inbox.lock().events.len() < ROOM {
                std::thread::yield_now();
            }
            inbox.stop(Duration::ZERO);
            inbox.close();
            assert_eq!(adding.join().unwrap(), ROOM);
        });
    }

    #[test]
    fn a_second_stop_only_shortens_the_first() {
        let inbox = Inbox::default();
        inbox.stop(Duration::from_secs(60));
        inbox.stop(Duration::from_secs(90));
        assert_eq!(inbox.next(None), Next::Event(Event::Stop(60_000)));
        assert!(!inbox.must_end());

        inbox.stop(Duration::ZERO);
        assert_eq!(inbox.next(None), Next::MustEnd);
        assert!(inbox.must_end());
    }
}
