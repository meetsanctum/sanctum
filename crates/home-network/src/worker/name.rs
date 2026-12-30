//! Which name the home is announced under. Other homes are told from this one
//! by their hosts' ids, and the names they are heard under are theirs.
//!
//! A home asks who is there from before it probes until it has announced, and
//! never claims a name it has heard another under. Leaving that to the
//! library's probe isn't enough: after the library moves to another name, it
//! can still answer for the first one, with this home's port, until a fresh
//! daemon takes over, and whoever hears that takes the first home's name for
//! this one's.
//!
//! Hearing it only once the name is claimed, it takes the next one with a
//! fresh daemon, before the library gets to move on itself.
//!
//! The library also notices another's claim only while it probes, for under a
//! second. So another home heard under this name once it is announced has it
//! asked for again, with a fresh daemon too.

use std::time::Duration;

use mdns_sd::{DaemonEvent, RRType, ResolvedService, ServiceEvent};

use super::{Worker, retrying};

// Between one asking again and the next, so that a device that goes on
// claiming the name without answering for it can't keep the home unannounced.
const AGAIN_AFTER: Duration = Duration::from_secs(60);
// Names kept as other homes': far more than one network has. The one this home
// has now is kept past that.
const MOST_OTHERS: usize = 64;

// The name to try when this one is another's, numbered as the library does.
fn next_name(name: &str) -> String {
    let numbered = name
        .strip_suffix(')')
        .and_then(|rest| rest.rsplit_once(" ("))
        .and_then(|(base, number)| Some((base, number.parse::<u32>().ok()?)));
    let (base, number) = numbered.unwrap_or((name, 1));
    let suffix = format!(" ({})", number.saturating_add(1));
    let end = base.floor_char_boundary(63 - suffix.len());
    format!("{}{suffix}", &base[..end])
}

// The library escapes a dot or backslash inside a label of a name.
pub(super) fn unescape(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match chars.peek() {
            Some(&next @ ('.' | '\\')) if c == '\\' => {
                plain.push(next);
                chars.next();
            }
            _ => plain.push(c),
        }
    }
    plain
}

/// The instance name in a full name of a service's.
pub(super) fn instance_name(fullname: &str, service: &str) -> Option<String> {
    let suffix = format!(".{service}.local.");
    let at = fullname.len().checked_sub(suffix.len())?;
    let (name, end) = (fullname.get(..at)?, fullname.get(at..)?);
    end.eq_ignore_ascii_case(&suffix).then(|| unescape(name))
}

impl Worker {
    // Hears the type announced: asking for it until the name has been
    // announced, and only listening after that. While a search is for that
    // type, its browse hears the same, and the library has one per type.
    pub(super) fn watch(&mut self) {
        let Some(announcement) = &self.announcement else {
            return;
        };
        if self.searches.contains_key(&announcement.service) {
            self.watch = None;
            return;
        }
        let asks = !self.was_announced;
        if self.watch.is_some() && self.watch_asks == asks {
            return;
        }
        let kind = format!("{}.local.", announcement.service);
        let events = retrying(|| {
            if asks {
                self.daemon.browse(&kind)
            } else {
                self.daemon.browse_cache(&kind)
            }
        });
        self.heard_others();
        (self.watch, self.watch_asks) = (events.ok(), asks);
    }

    // Takes in what the watch has heard and not yet told.
    fn heard_others(&mut self) {
        let Some(events) = self.watch.clone() else {
            return;
        };
        events.try_iter().for_each(|event| self.watched(event));
    }

    pub(super) fn watched(&mut self, event: ServiceEvent) {
        let (ServiceEvent::ServiceResolved(resolved), Some(announcement)) =
            (event, &self.announcement)
        else {
            return;
        };
        let service = announcement.service.clone();
        self.notice(&service, &resolved);
    }

    // Notes the name another home is under.
    pub(super) fn notice(&mut self, service: &str, resolved: &ResolvedService) {
        let Some(announcement) = &self.announcement else {
            return;
        };
        let another = resolved
            .txt_properties
            .get_property_val_str("id")
            .is_some_and(|id| id != announcement.host_id);
        if another
            && announcement.service == service
            && let Some(name) = instance_name(&resolved.fullname, service)
        {
            let name = name.to_lowercase();
            if self.others.len() < MOST_OTHERS || name == self.announced_as.to_lowercase() {
                self.others.insert(name);
            }
        }
    }

    // Moves on from a name another home is under, before it is probed for.
    pub(super) fn take_a_free_name(&mut self) {
        self.heard_others();
        let mut name = self.announced_as.clone();
        while self.others.contains(&name.to_lowercase()) {
            name = next_name(&name);
        }
        if let Some(announcement) = &mut self.announcement
            && name != self.announced_as
        {
            (self.log)(&format!("mDNS: announcing as \"{name}\""));
            announcement.name.clone_from(&name);
            self.announced_as = name;
        }
    }

    /// The name to take instead, when this one is heard to be another's while
    /// it is claimed and not yet announced.
    pub(super) fn name_after_claim(&self) -> Option<String> {
        let probing = !self.was_announced && self.registered.is_some();
        (probing && self.others.contains(&self.announced_as.to_lowercase()))
            .then(|| next_name(&self.announced_as))
    }

    /// When the name, announced and heard to be another's too, is to be asked
    /// for again.
    pub(super) fn ask_again_at(&self) -> Option<Duration> {
        let shared = self.was_announced && self.others.contains(&self.announced_as.to_lowercase());
        shared.then(|| self.asked_again.map_or(self.now, |last| last + AGAIN_AFTER))
    }

    // The name the library has moved to, when it has.
    pub(super) fn hear_library(&mut self, event: DaemonEvent) -> Option<String> {
        match event {
            // It has only the one service to announce.
            DaemonEvent::Announce(..) => {
                self.awaiting = None;
                self.was_announced = true;
                self.watch();
            }
            DaemonEvent::NameChange(change)
                if !matches!(change.rr_type, RRType::A | RRType::AAAA) =>
            {
                return self.renamed(&change.new_name);
            }
            _ => {}
        }
        None
    }

    // The library goes on answering for the first name too, with this home's
    // port and record, when that name has capitals: a fresh daemon holds only
    // the new one.
    fn renamed(&self, fullname: &str) -> Option<String> {
        let announcement = self.announcement.as_ref()?;
        let name = instance_name(fullname, &announcement.service)
            .filter(|name| *name != self.announced_as)?;
        (self.log)(&format!("mDNS: announcing as \"{name}\""));
        Some(name)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Condvar, Mutex};

    use super::super::Config;
    use super::*;
    use crate::addresses::HostNetworks;
    use crate::book::Book;
    use crate::{Inner, Shared};

    #[test]
    fn numbers_the_next_name() {
        assert_eq!(next_name("Sanctum"), "Sanctum (2)");
        assert_eq!(next_name("Sanctum (2)"), "Sanctum (3)");
        assert_eq!(next_name("Sanctum (old)"), "Sanctum (old) (2)");
    }

    #[test]
    fn keeps_numbered_names_within_a_dns_label() {
        assert_eq!(
            next_name(&"a".repeat(60)),
            format!("{} (2)", "a".repeat(59))
        );
        assert_eq!(
            next_name(&"a".repeat(63)),
            format!("{} (2)", "a".repeat(59))
        );
        assert_eq!(
            next_name(&"é".repeat(30)),
            format!("{} (2)", "é".repeat(29))
        );
        assert_eq!(
            next_name(&format!("{} (9)", "a".repeat(59))),
            format!("{} (10)", "a".repeat(58))
        );
        assert_eq!(
            next_name(&format!("{}é (9)", "家".repeat(19))),
            format!("{} (10)", "家".repeat(19))
        );
    }

    #[test]
    fn leaves_a_claimed_name_and_asks_for_an_announced_one_once_a_minute() {
        let shared = Arc::new(Shared {
            inner: Mutex::new(Inner {
                book: Book::new(),
                state: Default::default(),
                closed: false,
                announcement: None,
            }),
            news: Condvar::new(),
        });
        let config = Arc::new(Config {
            port: 0,
            physical: Arc::new(|_, _| false),
            networks: Box::new(HostNetworks::default),
        });
        let now = Duration::from_secs(600);
        let mut worker = Worker::new(shared, Arc::new(|_| {}), config, now).unwrap();
        assert_eq!(worker.ask_again_at(), None);
        // Not claimed yet: another is chosen as it is probed for.
        worker.announced_as = "Sanctum".to_string();
        worker.others.insert("sanctum".to_string());
        assert_eq!(worker.name_after_claim(), None);
        assert_eq!(worker.ask_again_at(), None);
        // Claimed and still probed for: the next one.
        worker.registered = Some("Sanctum._sanctum-test._tcp.local.".to_string());
        assert_eq!(worker.name_after_claim().as_deref(), Some("Sanctum (2)"));
        assert_eq!(worker.ask_again_at(), None);
        // Announced: the same one, asked for again.
        worker.was_announced = true;
        assert_eq!(worker.name_after_claim(), None);
        assert_eq!(worker.ask_again_at(), Some(now));
        let before = now - Duration::from_secs(5);
        worker.asked_again = Some(before);
        assert_eq!(
            worker.ask_again_at(),
            Some(before + Duration::from_secs(60))
        );
    }
}
