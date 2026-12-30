//! What was found, and what changed, so the core can ask for what is new.
//!
//! A device not seen for 10 minutes is lost. A sighting is kept only with
//! addresses an app may reach. Each answer names this run of the manager and
//! a number, and the core asks for what changed after it. An answer from
//! another run, or after more changes than are kept, holds every sighting
//! afresh.

use std::collections::hash_map::RandomState;
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::hash::BuildHasher;
use std::time::Duration;

use serde::Serialize;

use crate::addresses::HostNetworks;
use crate::sighting::{Heard, Lost, STALE, Sighting, is_name, sighting_of};

const KEPT_CHANGES: usize = 1_000;
// A network full of made-up names mustn't take the manager's memory: beyond
// these, new names are passed over.
const MAX_HEARD_PER_SERVICE: usize = 2_048;
// Each service has its own room, so that one type's made-up devices don't keep
// another's out. The core takes 10,000 in all.
const MAX_SIGHTINGS_PER_SERVICE: usize = 2_048;
const MAX_SIGHTINGS: usize = 8_192;

/// What the core hears: what changed after its `after`, or every sighting.
#[derive(Clone, Debug, Serialize)]
pub struct Answer {
    /// Where the next question starts.
    pub after: String,
    /// Whether `found` holds every sighting.
    pub full: bool,
    /// What is new or changed.
    pub found: Vec<Sighting>,
    /// What is gone.
    pub lost: Vec<Lost>,
}

impl Answer {
    /// The answer as the core reads it.
    pub fn to_json(&self) -> String {
        serde_json::to_string(self).expect("an answer is plain text and numbers")
    }
}

type Key = (String, String);

struct Change {
    seq: u64,
    key: Key,
    // None for a sighting that was lost.
    found: Option<Sighting>,
}

struct Kept {
    sighting: Sighting,
    seen_at: Duration,
}

/// The services looked for, what mDNS says of each, the sightings and their
/// changes. Times are what the caller's clock says.
pub(crate) struct Book {
    run: String,
    seq: u64,
    changes: VecDeque<Change>,
    // By service and instance name, with when it was last heard.
    heard: BTreeMap<String, BTreeMap<String, (Heard, Duration)>>,
    sightings: BTreeMap<Key, Kept>,
}

/// Which services `want` took up and let go.
pub(crate) struct Wanted {
    pub added: Vec<String>,
    pub removed: Vec<String>,
}

impl Book {
    pub fn new() -> Self {
        Self {
            run: run_id(),
            seq: 0,
            changes: VecDeque::new(),
            heard: BTreeMap::new(),
            sightings: BTreeMap::new(),
        }
    }

    pub fn seq(&self) -> u64 {
        self.seq
    }

    /// The services looked for.
    pub fn services(&self) -> impl Iterator<Item = &str> {
        self.heard.keys().map(String::as_str)
    }

    /// An empty book of a new run, looking for the same services.
    pub fn afresh(&self) -> Self {
        let mut book = Self::new();
        for service in self.services() {
            book.heard.insert(service.to_string(), BTreeMap::new());
        }
        book
    }

    /// Looks for the services asked for, and only those: one no longer asked
    /// for loses its sightings.
    pub fn want(&mut self, services: &[&str]) -> Wanted {
        let removed: Vec<String> = self
            .heard
            .keys()
            .filter(|service| !services.contains(&service.as_str()))
            .cloned()
            .collect();
        for service in &removed {
            self.heard.remove(service);
            for key in self.keys_of(service) {
                self.lose(&key);
            }
        }
        let mut added = Vec::new();
        for &service in services {
            if !self.heard.contains_key(service) {
                self.heard.insert(service.to_string(), BTreeMap::new());
                added.push(service.to_string());
            }
        }
        Wanted { added, removed }
    }

    /// Drops what mDNS said of a service's instances, before asking for them
    /// afresh, so that new addresses are taken in even when nothing else
    /// about a device changed.
    pub fn forget(&mut self, service: &str) {
        if let Some(instances) = self.heard.get_mut(service) {
            instances.clear();
        }
    }

    pub fn hear(&mut self, service: &str, name: &str, heard: Heard, now: Duration) {
        let Some(instances) = self.heard.get_mut(service) else {
            return;
        };
        let room = instances.len() < MAX_HEARD_PER_SERVICE || instances.contains_key(name);
        if is_name(name) && room {
            instances.insert(name.to_string(), (heard, now));
        }
    }

    /// Takes in what mDNS has said: a new or changed sighting is found, and
    /// one not seen for a while is lost.
    pub fn take(&mut self, now: Duration, networks: &HostNetworks) {
        // A network change must not leave an address an app may no longer
        // reach.
        let keys: Vec<Key> = self.sightings.keys().cloned().collect();
        for key in keys {
            let kept = &self.sightings[&key];
            let heard = Heard {
                host: kept.sighting.host.clone(),
                port: kept.sighting.port,
                addresses: kept.sighting.addresses.clone(),
                txt: Some(kept.sighting.txt.clone()),
            };
            match sighting_of(&key.0, &key.1, &heard, networks) {
                None => self.lose(&key),
                Some(sighting) if sighting != kept.sighting => {
                    self.keep(key, sighting, kept.seen_at);
                }
                Some(_) => {}
            }
        }
        let heard = std::mem::take(&mut self.heard);
        for (service, instances) in &heard {
            let mut seen = HashSet::new();
            for (name, (heard, seen_at)) in instances {
                if now.saturating_sub(*seen_at) >= STALE {
                    continue;
                }
                let key = (service.clone(), name.clone());
                let mut answered = heard.clone();
                // An answer that changes its port or TXT record may leave out
                // its addresses: it keeps those it had. One that moves it to
                // another host without them keeps it as it was until its new
                // addresses come, as the old host's aren't the new one's.
                if answered.addresses.is_empty()
                    && let Some(before) = self.sightings.get_mut(&key)
                {
                    if answered.host != before.sighting.host {
                        before.seen_at = *seen_at;
                        seen.insert(key);
                        continue;
                    }
                    answered.addresses = before.sighting.addresses.clone();
                }
                match sighting_of(service, name, &answered, networks) {
                    Some(sighting) => {
                        seen.insert(key.clone());
                        self.keep(key, sighting, *seen_at);
                    }
                    // Only addresses no app may reach: it's gone at once.
                    None if !heard.addresses.is_empty() => self.lose(&key),
                    None => {}
                }
            }
            for key in self.keys_of(service) {
                if !seen.contains(&key) && now.saturating_sub(self.sightings[&key].seen_at) >= STALE
                {
                    self.lose(&key);
                }
            }
        }
        self.heard = heard;
    }

    fn keys_of(&self, service: &str) -> Vec<Key> {
        self.of(service).cloned().collect()
    }

    fn count_of(&self, service: &str) -> usize {
        self.of(service).count()
    }

    fn of<'a>(&'a self, service: &'a str) -> impl Iterator<Item = &'a Key> {
        self.sightings
            .range((service.to_string(), String::new())..)
            .map(|(key, _)| key)
            .take_while(move |key| key.0 == service)
    }

    fn keep(&mut self, key: Key, sighting: Sighting, seen_at: Duration) {
        let before = self.sightings.get(&key);
        let full = || {
            self.sightings.len() >= MAX_SIGHTINGS
                || self.count_of(&key.0) >= MAX_SIGHTINGS_PER_SERVICE
        };
        if before.is_none() && full() {
            return;
        }
        let changed = before.is_none_or(|kept| kept.sighting != sighting);
        if changed {
            self.record(key.clone(), Some(sighting.clone()));
        }
        self.sightings.insert(key, Kept { sighting, seen_at });
    }

    fn lose(&mut self, key: &Key) {
        if self.sightings.remove(key).is_some() {
            self.record(key.clone(), None);
        }
    }

    fn record(&mut self, key: Key, found: Option<Sighting>) {
        self.seq += 1;
        self.changes.push_back(Change {
            seq: self.seq,
            key,
            found,
        });
        if self.changes.len() > KEPT_CHANGES {
            self.changes.pop_front();
        }
    }

    /// The number an earlier answer of this run gave, if every change since
    /// is still kept.
    pub fn position(&self, after: Option<&str>) -> Option<u64> {
        let mut parts = after?.split(':');
        if parts.next()? != self.run {
            return None;
        }
        let from = parts.next()?.parse().ok()?;
        (from <= self.seq && !self.overran(from)).then_some(from)
    }

    /// Whether changes after `from` are no longer all kept.
    pub fn overran(&self, from: u64) -> bool {
        let oldest = self
            .changes
            .front()
            .map_or(self.seq + 1, |change| change.seq);
        from + 1 < oldest
    }

    /// What changed after `from`, or every sighting for none.
    pub fn answer(&self, from: Option<u64>) -> Answer {
        let mut answer = Answer {
            after: format!("{}:{}", self.run, self.seq),
            full: from.is_none(),
            found: Vec::new(),
            lost: Vec::new(),
        };
        let Some(from) = from else {
            answer.found = self
                .sightings
                .values()
                .map(|kept| kept.sighting.clone())
                .collect();
            return answer;
        };
        // The last of each sighting's changes.
        let mut last: Vec<&Change> = Vec::new();
        let mut places = HashMap::new();
        for change in self.changes.iter().filter(|change| change.seq > from) {
            let place = *places.entry(&change.key).or_insert(last.len());
            match last.get_mut(place) {
                Some(earlier) => *earlier = change,
                None => last.push(change),
            }
        }
        for change in last {
            match &change.found {
                Some(sighting) => answer.found.push(sighting.clone()),
                None => answer.lost.push(Lost {
                    service: change.key.0.clone(),
                    name: change.key.1.clone(),
                }),
            }
        }
        answer
    }
}

// Tells this run of the manager from any other. The standard library seeds
// each hasher from the system's randomness.
fn run_id() -> String {
    let word = || RandomState::new().hash_one(std::process::id());
    format!("{:016x}{:016x}", word(), word())
}
