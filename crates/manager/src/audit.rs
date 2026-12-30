//! What the manager did on its own, which the household sees in Activity:
//! numbered, the last 1,000, in a file of its own. The core asks for what is
//! new and copies it, by the audit's id and each entry's number.

use std::collections::VecDeque;
use std::fs;
use std::io;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use x509_cert::der::DateTime;

use crate::{files, say, state};

/// How many entries are kept.
const KEPT: usize = 1_000;

/// How something ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Outcome {
    /// It was done.
    Ok,
    /// It couldn't be done.
    Failed,
}

/// Something the manager did.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Entry {
    /// What, by a name the core and the apps have words for.
    pub action: String,
    /// How it ended.
    pub outcome: Outcome,
    /// Why, where it failed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    /// What else there is to say, an object.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<Map<String, Value>>,
}

#[derive(Serialize, Deserialize)]
struct Numbered {
    n: u64,
    at: String,
    #[serde(flatten)]
    entry: Entry,
}

#[derive(Serialize, Deserialize)]
struct Kept {
    /// A new audit counts from one again, and the core copies it afresh.
    id: String,
    next: u64,
    entries: VecDeque<Numbered>,
}

pub struct Audit {
    path: PathBuf,
    kept: Mutex<Kept>,
}

impl Audit {
    /// The audit kept at `path`, or a new one. A damaged one is set aside: the
    /// core has copied what was in it, and the home goes on without.
    pub fn open(path: PathBuf) -> io::Result<Self> {
        let kept = match files::read(&path) {
            Ok(kept) => kept,
            Err(error) if error.kind() == io::ErrorKind::InvalidData => {
                say!("{error}; starting a new one");
                fs::rename(&path, path.with_extension("json.damaged"))?;
                None
            }
            Err(error) => return Err(error),
        };
        let kept = match kept {
            Some(kept) => kept,
            None => Kept {
                id: state::random_id()?,
                next: 1,
                entries: VecDeque::new(),
            },
        };
        Ok(Self {
            path,
            kept: Mutex::new(kept),
        })
    }

    /// Adds an entry, on the disk once this returns.
    pub fn record(&self, entry: Entry) {
        let mut kept = self.lock();
        let numbered = Numbered {
            n: kept.next,
            at: written(SystemTime::now()),
            entry,
        };
        kept.next += 1;
        kept.entries.push_back(numbered);
        while kept.entries.len() > KEPT {
            kept.entries.pop_front();
        }
        // It stays in memory, and goes with the next one.
        if let Err(error) = files::write(&self.path, &*kept) {
            say!("couldn't keep what goes into Activity: {error}");
        }
    }

    /// Its id and the entries after number `n`, the oldest first.
    pub fn after(&self, n: u64) -> Value {
        let kept = self.lock();
        let entries: Vec<_> = kept.entries.iter().filter(|entry| entry.n > n).collect();
        json!({ "audit": kept.id, "entries": entries })
    }

    fn lock(&self) -> MutexGuard<'_, Kept> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// A time as the core reads it, to the millisecond.
fn written(at: SystemTime) -> String {
    let since = at
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    let seconds = DateTime::from_unix_duration(since).unwrap_or(DateTime::INFINITY);
    let seconds = seconds.to_string();
    let seconds = seconds.trim_end_matches('Z');
    format!("{seconds}.{:03}Z", since.subsec_millis())
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;

    struct File(PathBuf);

    impl File {
        fn new(name: &str) -> Self {
            let folder = std::env::temp_dir().join(format!("sm-au-{}-{name}", std::process::id()));
            fs::create_dir_all(&folder).unwrap();
            Self(folder.join("audit.json"))
        }

        fn open(&self) -> Audit {
            Audit::open(self.0.clone()).unwrap()
        }
    }

    impl Drop for File {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(self.0.parent().unwrap());
        }
    }

    fn did(action: &str) -> Entry {
        Entry {
            action: action.into(),
            outcome: Outcome::Ok,
            reason: None,
            detail: None,
        }
    }

    fn numbers(answer: &Value) -> Vec<u64> {
        let entries = answer["entries"].as_array().unwrap();
        entries.iter().map(|e| e["n"].as_u64().unwrap()).collect()
    }

    #[test]
    fn entries_are_numbered_kept_across_a_restart_and_answered_after_one() {
        let file = File::new("a");
        let audit = file.open();
        audit.record(did("service.start"));
        audit.record(Entry {
            outcome: Outcome::Failed,
            reason: Some("No room".into()),
            detail: Some(Map::from_iter([("service".into(), json!("zigbee2mqtt"))])),
            ..did("service.wait")
        });

        let again = file.open();

        let all = again.after(0);
        assert_eq!(all, audit.after(0));
        assert_eq!(all["audit"].as_str().unwrap().len(), 36);
        assert_eq!(numbers(&all), [1, 2]);
        let mut second = all["entries"][1].clone();
        let at = second["at"].take();
        assert_eq!(at.as_str().unwrap().len(), "2026-10-28T12:00:00.000Z".len());
        assert_eq!(
            second,
            json!({
                "n": 2,
                "at": null,
                "action": "service.wait",
                "outcome": "failed",
                "reason": "No room",
                "detail": { "service": "zigbee2mqtt" },
            })
        );
        assert_eq!(numbers(&again.after(1)), [2]);
        again.record(did("service.start"));
        assert_eq!(numbers(&again.after(2)), [3]);
    }

    #[test]
    fn the_last_1000_are_kept() {
        let file = File::new("b");
        let audit = file.open();
        // As many as fit, without a write to the disk for each.
        audit.lock().entries = (1..=KEPT as u64)
            .map(|n| Numbered {
                n,
                at: String::new(),
                entry: did("service.restart"),
            })
            .collect();
        audit.lock().next = KEPT as u64 + 1;

        for _ in 0..5 {
            audit.record(did("service.restart"));
        }

        let kept = numbers(&file.open().after(0));
        assert_eq!((kept.len(), kept[0], kept[999]), (1_000, 6, 1_005));
    }

    #[test]
    fn a_damaged_one_is_set_aside_for_a_new_one() {
        let file = File::new("c");
        file.open().record(did("service.start"));
        let id = file.open().after(0)["audit"].clone();
        fs::write(&file.0, "{\"id\"").unwrap();

        let audit = file.open();
        audit.record(did("service.stop"));

        let answer = file.open().after(0);
        assert_ne!(answer["audit"], id);
        assert_eq!(numbers(&answer), [1]);
        let aside = fs::read_to_string(file.0.with_extension("json.damaged"));
        assert_eq!(aside.unwrap(), "{\"id\"");
    }

    #[test]
    fn times_are_written_to_the_millisecond() {
        let at = SystemTime::UNIX_EPOCH + Duration::from_millis(1_793_188_800_042);
        assert!(written(at).ends_with(":00.042Z"), "{}", written(at));
    }
}
