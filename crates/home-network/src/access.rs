//! Whether the system lets this program reach the home's network.
//!
//! macOS refuses a program the local network until the person allows it, and
//! right after an update the first tries can fail although it is allowed:
//! every send ends with "No route to host". The mDNS library passes send
//! errors over, so a message of its own says whether sending works.

use std::io::ErrorKind;
use std::net::{Ipv4Addr, SocketAddrV4};
use std::time::Duration;

use socket2::{Domain, Protocol, Socket, Type};

/// Whether finding and announcing can work.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum State {
    /// The home's network is there to use.
    #[default]
    Open,
    /// The computer is on no network.
    NoNetwork,
    /// The system has refused the home's network for a while.
    Blocked,
}

/// How a message onto the home's network went.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Reach {
    Sent,
    /// Every interface answered "No route to host".
    Refused,
    /// Failed for another reason, such as a network that is going away.
    Failed,
}

const BLOCKED_AFTER: Duration = Duration::from_secs(10);
const FIRST_RETRY: Duration = Duration::from_secs(1);
const LAST_RETRY: Duration = Duration::from_secs(30);
const LOOK_EVERY: Duration = Duration::from_secs(60);

/// What the messages so far say: soon tried again after a refusal, then
/// calmly, and blocked only once it has lasted.
#[derive(Default)]
pub(crate) struct Access {
    state: State,
    refused_since: Option<Duration>,
    retry: Duration,
    next: Duration,
}

impl Access {
    #[cfg(test)]
    pub fn state(&self) -> State {
        self.state
    }

    /// What the state is to be, after a message that went as `reach`, where
    /// it was `before`. Only a message that went says the network is there
    /// again: not another failure, nor a refusal that hasn't lasted, as a
    /// fresh worker's first ones.
    pub fn next_state(&self, before: State, reach: Option<Reach>) -> State {
        match self.state {
            State::Open if reach != Some(Reach::Sent) => before,
            state => state,
        }
    }

    /// When to send the next message.
    pub fn due(&self) -> Duration {
        self.next
    }

    /// Takes in how a message went, none meaning there was no network to send
    /// it on. True when a refusal just ended.
    pub fn take(&mut self, now: Duration, reach: Option<Reach>) -> bool {
        self.next = now + LOOK_EVERY;
        match reach {
            None => {
                self.state = State::NoNetwork;
                self.refused_since = None;
            }
            Some(Reach::Refused) => {
                let since = *self.refused_since.get_or_insert_with(|| {
                    self.retry = Duration::ZERO;
                    now
                });
                self.retry = (self.retry * 2).clamp(FIRST_RETRY, LAST_RETRY);
                self.next = now + self.retry;
                self.state = if now - since >= BLOCKED_AFTER {
                    State::Blocked
                } else {
                    State::Open
                };
            }
            Some(Reach::Sent) => {
                self.state = State::Open;
                return self.refused_since.take().is_some();
            }
            Some(Reach::Failed) => self.state = State::Open,
        }
        false
    }
}

/// Sends an empty mDNS message, which asks nothing, from each address. None
/// for no address.
pub(crate) fn send_nothing(from: &[Ipv4Addr], port: u16) -> Option<Reach> {
    let group = SocketAddrV4::new(Ipv4Addr::new(224, 0, 0, 251), port);
    let send = |address: &Ipv4Addr| -> std::io::Result<usize> {
        let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
        socket.set_multicast_if_v4(address)?;
        // A header with no questions and no answers.
        socket.send_to(&[0; 12], &group.into())
    };
    let results: Vec<_> = from.iter().map(send).collect();
    if results.is_empty() {
        None
    } else if results.iter().any(Result::is_ok) {
        Some(Reach::Sent)
    } else if results
        .iter()
        .all(|result| matches!(result, Err(error) if error.kind() == ErrorKind::HostUnreachable))
    {
        Some(Reach::Refused)
    } else {
        Some(Reach::Failed)
    }
}
