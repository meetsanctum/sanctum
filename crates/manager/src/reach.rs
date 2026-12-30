//! What an app may reach on the home's network, as the core asks for it: the
//! addresses of the devices it found, on its ports.
//!
//! Whoever is on the home's network says what is found there, so an address can
//! be any. Only a home's own go on to the box program, which refuses this
//! computer's.

use std::net::Ipv4Addr;

use serde::{Deserialize, Serialize};

/// The most addresses one policy holds, and the most ports and ranges.
const ADDRESSES: usize = 256;
const PORTS: usize = 16;
/// Where ranges lie: the ports devices hand out for a session, never those their
/// other services listen on.
const FIRST_IN_RANGES: u16 = 49_152;

/// Whether an address is on a home's own network.
pub type IsHome = fn(Ipv4Addr) -> bool;

/// Whether an address is one of those that networks keep for themselves.
pub fn is_home(address: Ipv4Addr) -> bool {
    address.is_private()
}

/// A policy, as the core names it: by its own run and a count.
#[derive(Debug, Deserialize)]
pub struct Policy {
    pub core: String,
    pub count: u64,
    addresses: Vec<Ipv4Addr>,
    ports: Vec<Ports>,
}

/// Which policy: the run of the core that made it, and its count there.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Named {
    pub core: String,
    pub count: u64,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(untagged)]
enum Ports {
    One(u16),
    /// Both ends included.
    Range(u16, u16),
}

/// What an app may reach, as its program is told.
#[derive(Clone, Debug, Serialize)]
pub struct Reach {
    /// Rises with each change, whichever run of the core asked for it. Set as it
    /// is sent.
    pub count: u64,
    addresses: Vec<Ipv4Addr>,
    ports: Vec<Ports>,
}

impl Reach {
    /// Nothing at all.
    pub fn nothing() -> Self {
        Self {
            count: 0,
            addresses: Vec::new(),
            ports: Vec::new(),
        }
    }
}

impl Policy {
    pub fn name(&self) -> Named {
        Named {
            core: self.core.clone(),
            count: self.count,
        }
    }

    pub fn is_valid(&self) -> bool {
        let names_a_run = (1..=64).contains(&self.core.len())
            && self
                .core
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'));
        names_a_run
            && self.count > 0
            && self.addresses.len() <= ADDRESSES
            && self.ports.len() <= PORTS
            && self.ports.iter().all(|ports| match *ports {
                Ports::One(port) => port > 0,
                Ports::Range(from, to) => FIRST_IN_RANGES <= from && from < to,
            })
    }

    /// What it lets an app reach, and how many of its addresses are left out as
    /// no home's.
    pub fn reach(&self, is_home: IsHome) -> (Reach, usize) {
        let addresses: Vec<_> = self
            .addresses
            .iter()
            .copied()
            .filter(|address| is_home(*address))
            .collect();
        let left_out = self.addresses.len() - addresses.len();
        let reach = Reach {
            count: 0,
            addresses,
            ports: self.ports.clone(),
        };
        (reach, left_out)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn policy(change: Value) -> Option<Policy> {
        let mut policy = json!({
            "core": "c-1_a", "count": 1, "addresses": ["192.168.1.40"], "ports": [80],
        });
        for (name, value) in change.as_object().unwrap() {
            policy[name] = value.clone();
        }
        serde_json::from_value::<Policy>(policy)
            .ok()
            .filter(Policy::is_valid)
    }

    #[test]
    fn only_a_homes_addresses_go_on() {
        let policy = policy(json!({ "addresses": [
            "192.168.1.40", "10.0.0.7", "172.16.0.1", "172.31.255.254",
            "172.15.0.1", "172.32.0.1", "192.169.0.1", "11.0.0.1", "8.8.8.8", "1.1.1.1",
            "100.64.0.1", "169.254.1.1", "127.0.0.1", "0.0.0.0", "224.0.0.251",
            "255.255.255.255",
        ] }))
        .unwrap();

        let (reach, left_out) = policy.reach(is_home);

        assert_eq!(left_out, 12);
        assert_eq!(
            serde_json::to_value(reach).unwrap(),
            json!({
                "count": 0,
                "addresses": ["192.168.1.40", "10.0.0.7", "172.16.0.1", "172.31.255.254"],
                "ports": [80],
            })
        );
    }

    #[test]
    fn a_policy_past_a_limit_or_written_another_way_is_none() {
        let addresses = |many: usize| {
            let all = (0..many).map(|n| format!("10.0.{}.{}", n / 250, n % 250 + 1));
            json!({ "addresses": all.collect::<Vec<_>>() })
        };
        let ports = |many: u16| json!({ "ports": (1..=many).collect::<Vec<_>>() });
        for fits in [
            json!({}),
            json!({ "addresses": [], "ports": [] }),
            json!({ "ports": [1, 65_535, [49_152, 65_535]] }),
            json!({ "core": "c".repeat(64) }),
            addresses(ADDRESSES),
            ports(PORTS as u16),
        ] {
            assert!(policy(fits.clone()).is_some(), "{fits}");
        }
        for odd in [
            json!({ "core": "" }),
            json!({ "core": "c".repeat(65) }),
            json!({ "core": "c 1" }),
            json!({ "count": 0 }),
            json!({ "count": -1 }),
            json!({ "count": 1.5 }),
            json!({ "addresses": ["192.168.01.40"] }),
            json!({ "addresses": ["fd00::1"] }),
            json!({ "addresses": ["device.local"] }),
            json!({ "ports": [0] }),
            json!({ "ports": [65_536] }),
            json!({ "ports": [[1_024, 2_048]] }),
            json!({ "ports": [[49_151, 50_000]] }),
            json!({ "ports": [[50_000, 50_000]] }),
            json!({ "ports": [[50_001, 50_000]] }),
            addresses(ADDRESSES + 1),
            ports(PORTS as u16 + 1),
        ] {
            assert!(policy(odd.clone()).is_none(), "{odd}");
        }
    }
}
