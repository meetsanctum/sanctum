//! What an app uses, and deleting what it kept. An app's data is in a folder
//! of its own, `apps/<id>`, its database in `app.db` there.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, SyncSender};
use std::thread;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{Value, json};

use crate::run::Handle;
use crate::running::State;
use crate::starts::Starts;
use crate::{files, say};

/// The longest id, which fits every system's file names.
const ID_BYTES: usize = 128;
/// How long an app's processor time is watched to say its share.
const WATCHED: Duration = Duration::from_secs(1);
/// How long a program may take to say what an app uses.
const ANSWER: Duration = Duration::from_secs(1);

/// An app's id, which can name a folder and nothing else: two or more words of
/// small letters, digits and hyphens with dots between, such as
/// `sanctum.example`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AppId(String);

impl AppId {
    pub fn parse(id: &str) -> Option<Self> {
        let is_word = |word: &str| {
            word.starts_with(|first: char| first.is_ascii_lowercase())
                && word
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        };
        let first = id.split('.').next().unwrap_or_default();
        let fits = id.len() <= ID_BYTES
            && id.contains('.')
            && id.split('.').all(is_word)
            && !names_a_device(first);
        fits.then(|| Self(id.into()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The folder of its data, in the folder of every app's.
    fn data(&self, apps: &Path) -> PathBuf {
        apps.join(&self.0)
    }
}

/// The file of an app's database, in the folder of every app's data.
pub fn database(apps: &Path, app: &AppId) -> PathBuf {
    app.data(apps).join("app.db")
}

/// Whether Windows takes a file of this name, whatever follows its first dot,
/// for a device. Refused everywhere, as an id means the same on every system.
fn names_a_device(first: &str) -> bool {
    let numbered = |name| {
        first
            .strip_prefix(name)
            .is_some_and(|rest| matches!(rest.as_bytes(), [b'0'..=b'9']))
    };
    matches!(first, "con" | "prn" | "aux" | "nul") || numbered("com") || numbered("lpt")
}

/// What a program says an app uses.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Used {
    /// Assigned by the manager for each start, across both groups.
    #[serde(skip)]
    pub run: u64,
    pub memory_bytes: u64,
    /// Counts up since the app started.
    pub processor_ms: u64,
}

/// Questions a program hasn't answered yet, each given up on after a while, so
/// that one that never answers doesn't gather them.
#[derive(Default)]
pub struct Asked(Vec<(String, Instant, SyncSender<Used>)>);

impl Asked {
    pub fn add(&mut self, id: String, answer: SyncSender<Used>) {
        self.0.retain(|(_, since, _)| since.elapsed() < ANSWER);
        self.0.push((id, Instant::now(), answer));
    }

    /// Gives what was heard to everyone who asked for it.
    pub fn answer(&mut self, id: &str, used: Used) {
        for (_, _, answer) in self.0.extract_if(.., |(asked, ..)| asked == id) {
            let _ = answer.try_send(used);
        }
    }

    pub fn clear(&mut self) {
        self.0.clear();
    }

    pub fn forget(&mut self, id: &str) {
        self.0.retain(|(asked, ..)| asked != id);
    }
}

/// What an app uses: its memory, its share of one processor core in percent
/// over the next second, and the bytes of its data in the folder `apps`. What
/// isn't known is null, as the first two are of an app that isn't running.
pub fn usage(handle: &Handle, apps: &Path, app: &AppId) -> Value {
    let ask = || {
        let (answer, heard) = mpsc::sync_channel(1);
        handle.ask_usage(app.as_str(), answer);
        heard
            .recv_timeout(ANSWER)
            .ok()
            .map(|used| (used, Instant::now()))
    };
    let first = ask();
    let second = first.and_then(|_| {
        thread::sleep(WATCHED);
        ask()
    });
    let processor = first.zip(second).and_then(share);
    json!({
        "memoryBytes": second.or(first).map(|(used, _)| used.memory_bytes),
        "processor": processor,
        "dataBytes": bytes_in(&app.data(apps)),
    })
}

/// The share of one core used between two answers, in percent. None if it
/// started again in between.
fn share(((before, from), (after, to)): ((Used, Instant), (Used, Instant))) -> Option<f64> {
    if before.run != after.run {
        return None;
    }
    let used = after.processor_ms.checked_sub(before.processor_ms)?;
    let passed = to.duration_since(from).as_secs_f64() * 1000.0;
    (passed > 0.0).then_some(used as f64 / passed * 100.0)
}

/// The bytes of the files in a folder and in those inside it, not of what
/// links in it lead to. None if there is no such folder.
pub fn bytes_in(folder: &Path) -> Option<u64> {
    let mut bytes = 0;
    let mut folders = vec![folder.to_owned()];
    if !fs::symlink_metadata(folder).ok()?.is_dir() {
        return None;
    }
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).ok()? {
            // One that is gone meanwhile takes nothing.
            let Ok((entry, about)) = entry.and_then(|entry| Ok((entry.path(), entry.metadata()?)))
            else {
                continue;
            };
            if about.is_dir() {
                folders.push(entry);
            } else if about.is_file() {
                bytes += about.len();
            }
        }
    }
    Some(bytes)
}

/// Why an app's data is still there.
#[derive(Debug)]
pub enum Kept {
    /// It runs.
    Running,
    /// Another request about it isn't done.
    Busy,
    Failed(io::Error),
}

/// Deletes an app's data from the folder `apps`. It is gone for good once this
/// returns, and so it is if there was none.
pub fn delete_data(starts: &Starts, app: &AppId) -> Result<(), Kept> {
    // It can't start while this is held.
    let _turn = starts.turns.take(app.as_str()).ok_or(Kept::Busy)?;
    if matches!(starts.handle.state(app.as_str()), State::Running) {
        return Err(Kept::Running);
    }
    let apps = &starts.data;
    remove(&app.data(apps)).map_err(Kept::Failed)?;
    // Also when it was gone already: a power cut may have come before the last
    // time was on the disk.
    files::sync_folder(apps);
    say!("deleted the data of {}", app.as_str());
    Ok(())
}

/// Removes a folder with all in it. A link goes itself, and never what it
/// leads to.
pub fn remove(folder: &Path) -> io::Result<()> {
    let removed = fs::symlink_metadata(folder).and_then(|about| {
        if about.is_dir() {
            fs::remove_dir_all(folder)
        } else {
            // Windows removes a link to a folder as a folder.
            fs::remove_file(folder).or_else(|error| fs::remove_dir(folder).map_err(|_| error))
        }
    });
    match removed {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_id_names_one_folder_in_the_apps_folder_and_nothing_else() {
        let longest = format!("a.{}", "b".repeat(ID_BYTES - 2));
        for id in [
            "sanctum.example",
            "a.b",
            "my-app.v2.x9",
            "console.app",
            "com.example",
            &longest,
        ] {
            let app = AppId::parse(id).expect(id);
            let data = app.data(Path::new("apps"));
            assert_eq!(data.parent(), Some(Path::new("apps")), "{id}");
            assert_eq!(data.file_name(), Some(id.as_ref()), "{id}");
        }
        for id in [
            "",
            ".",
            "..",
            "...",
            "example",
            ".example",
            "example.",
            "a..b",
            "a./b",
            "a.b/c",
            "../a.b",
            "a.b/..",
            "a.b\\c",
            "..\\a.b",
            "/a.b",
            "c:a.b",
            "a.b:stream",
            "a.b ",
            "a.b\0",
            "a.b\n",
            "%2e%2e",
            "a.%62",
            "Sanctum.Example",
            "sanctum.EXAMPLE",
            "a.é",
            "a.1b",
            "1a.b",
            "-a.b",
            &format!("{longest}b"),
        ] {
            assert_eq!(AppId::parse(id), None, "{id:?}");
        }
    }

    /// The same cases as in `packages/app-sdk/test/app-id.test.ts`, whose rule
    /// tells an app's developer first.
    #[test]
    fn an_id_does_not_begin_with_a_name_windows_keeps_for_a_device() {
        let numbered = |name| (0..=9).map(move |number| format!("{name}{number}"));
        let names = ["con", "prn", "aux", "nul"].map(String::from);
        for name in names
            .into_iter()
            .chain(numbered("com"))
            .chain(numbered("lpt"))
        {
            for id in [format!("{name}.example"), format!("{name}.example.more")] {
                assert_eq!(AppId::parse(&id), None, "{id}");
            }
        }
        for id in [
            "console.example",
            "com.example",
            "com10.example",
            "com-1.example",
            "lpt.example",
            "con-1.example",
            "sanctum.con",
            "sanctum.nul.com1",
        ] {
            assert!(AppId::parse(id).is_some(), "{id}");
        }
    }

    /// The folder of every app's data, with something beside it.
    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("sm-apps-{}-{name}", std::process::id()));
            fs::create_dir_all(path.join("apps/sanctum.example/more")).unwrap();
            fs::create_dir_all(path.join("beside")).unwrap();
            fs::write(path.join("beside/file"), "not an app's").unwrap();
            Self(path)
        }

        fn apps(&self) -> PathBuf {
            self.0.join("apps")
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn removing_takes_an_apps_folder_alone_and_again_is_no_failure() {
        let folder = Folder::new("a");
        let data = folder.apps().join("sanctum.example");
        fs::write(data.join("app.db"), "data").unwrap();
        fs::write(data.join("more/file"), "more").unwrap();
        fs::create_dir(folder.apps().join("sanctum.example-two")).unwrap();
        assert_eq!(bytes_in(&data), Some(8));

        remove(&data).unwrap();
        remove(&data).unwrap();

        assert!(!data.exists());
        assert_eq!(bytes_in(&data), None);
        assert!(folder.apps().join("sanctum.example-two").exists());
    }

    #[test]
    fn starting_and_deleting_data_wait_for_the_same_apps_turn() {
        use std::sync::{Arc, Barrier};

        use crate::audit::Audit;
        use crate::packages::Package;

        let folder = Folder::new("turns");
        let audit = Arc::new(Audit::open(folder.0.join("audit.json")).unwrap());
        let mut starts = Starts::of_nobody(&folder.0, audit.clone());
        starts.handle = Handle::to_idle(audit);
        let app = AppId::parse("sanctum.example").unwrap();
        starts.packages.insert(
            app.as_str().into(),
            Package {
                version: "1.0.0".into(),
                folder: "1.0.0+test".into(),
                path: folder.0.join("package"),
            },
        );
        let data = database(&folder.apps(), &app);
        // Once its turn is free, start refuses the oversized data without a program.
        fs::File::create(&data)
            .unwrap()
            .set_len(100 * 1024 * 1024)
            .unwrap();
        let body = br#"{"folder":"1.0.0+test","memoryMb":64,"dataMb":32}"#;
        let barrier = Barrier::new(2);
        let turn = starts.turns.take(app.as_str()).unwrap();
        thread::scope(|scope| {
            let (done, heard) = mpsc::sync_channel(1);
            let (starts, app, barrier) = (&starts, &app, &barrier);
            let request = scope.spawn(move || {
                barrier.wait();
                done.send(starts.start(app, body).status).unwrap();
            });
            barrier.wait();
            assert!(matches!(
                heard.recv_timeout(Duration::from_millis(100)),
                Err(mpsc::RecvTimeoutError::Timeout)
            ));
            assert!(data.exists());
            drop(turn);
            assert_eq!(heard.recv_timeout(Duration::from_secs(2)).unwrap(), 409);
            request.join().unwrap();
        });

        let turn = starts.turns.take(app.as_str()).unwrap();
        thread::scope(|scope| {
            let (done, heard) = mpsc::sync_channel(1);
            let (starts, app, barrier) = (&starts, &app, &barrier);
            let request = scope.spawn(move || {
                barrier.wait();
                done.send(delete_data(starts, app)).unwrap();
            });
            barrier.wait();
            assert!(matches!(
                heard.recv_timeout(Duration::from_millis(100)),
                Err(mpsc::RecvTimeoutError::Timeout)
            ));
            assert!(data.exists());
            drop(turn);
            assert!(heard.recv_timeout(Duration::from_secs(2)).unwrap().is_ok());
            request.join().unwrap();
        });
        assert!(!data.exists());
    }

    #[test]
    fn links_go_themselves_and_what_they_lead_to_stays_and_counts_for_nothing() {
        let folder = Folder::new("b");
        let link = sanctum_platform::test_support::link;
        let beside = folder.0.join("beside");
        let data = folder.apps().join("sanctum.example");
        if !link(beside.clone(), data.join("folder")).unwrap() {
            return;
        }
        assert!(link(beside.join("file"), data.join("more/file")).unwrap());
        let linked = folder.apps().join("sanctum.linked");
        assert!(link(beside.clone(), linked.clone()).unwrap());
        assert_eq!(bytes_in(&data), Some(0));
        assert_eq!(bytes_in(&linked), None);

        remove(&data).unwrap();
        remove(&linked).unwrap();

        assert!(fs::symlink_metadata(&linked).is_err());
        assert!(!data.exists());
        assert!(beside.join("file").exists());
    }

    #[test]
    fn a_share_is_of_one_core_and_none_over_a_restart() {
        let used = |processor_ms| Used {
            run: 1,
            memory_bytes: 0,
            processor_ms,
        };
        let now = Instant::now();
        let later = now + Duration::from_secs(2);

        assert_eq!(share(((used(100), now), (used(900), later))), Some(40.0));
        assert_eq!(share(((used(900), now), (used(100), later))), None);
        assert_eq!(share(((used(0), now), (used(1), now))), None);
        let restarted = Used {
            run: 2,
            ..used(900)
        };
        assert_eq!(share(((used(100), now), (restarted, later))), None);
    }

    #[test]
    fn questions_nobody_answers_do_not_gather() {
        let mut asked = Asked::default();
        let (answer, _heard) = mpsc::sync_channel(1);
        let long_ago = Instant::now().checked_sub(ANSWER * 2).unwrap();
        asked.0.push(("a.b".into(), long_ago, answer.clone()));

        asked.add("a.c".into(), answer);

        assert_eq!(asked.0.len(), 1);
        assert_eq!(asked.0[0].0, "a.c");
    }
}
