//! Whatever stops a box in the middle of its work, its database opens again
//! with all that was committed, or after a power cut with all that was synced.
//! One box's every step on its files is kept. Then the files are put together
//! as they'd be had it been stopped at each of those steps.

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Mutex, PoisonError};
use std::thread;
use std::time::Duration;

use serde_json::Value;

use crate::boxes::Boxes;
use crate::engine::Engine;
use crate::output::Output;
use crate::protocol::Start;

/// Where to leave a copy of every state the files were put in, for another
/// SQLite to look at (tests/database.test.mjs).
const COPIES: &str = "SANCTUM_BOX_STOPS";

/// What happened to one of a database's files, by its number, or what its app
/// said meanwhile.
#[derive(Clone, Debug)]
pub enum Step {
    Created(usize),
    Wrote(usize, u64, Vec<u8>),
    Cut(usize, u64),
    Synced(usize),
    Deleted(usize),
    SyncedFolder,
    Failed,
    Said(String),
}

static STEPS: Mutex<BTreeMap<PathBuf, Vec<Step>>> = Mutex::new(BTreeMap::new());

/// Keeps a step of the box whose database this is, if a test watches it.
pub fn add(data: Option<&Path>, step: Step) {
    let mut steps = STEPS.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(steps) = data.and_then(|data| steps.get_mut(data)) {
        steps.push(step);
    }
}

/// Keeps every step on this database while something runs.
pub fn watched<T>(data: &Path, run: impl FnOnce() -> T) -> (Vec<Step>, T) {
    STEPS.lock().unwrap().insert(data.into(), Vec::new());
    let done = run();
    (STEPS.lock().unwrap().remove(data).unwrap(), done)
}

/// Boxes in this process, and what they report.
pub struct Running {
    boxes: Boxes,
    reports: Receiver<String>,
}

impl Running {
    pub fn new() -> Self {
        let (reader, writer) = io::pipe().unwrap();
        let (output, _) = Output::start(writer).unwrap();
        let (sender, reports) = mpsc::channel();
        thread::spawn(move || {
            for line in BufReader::new(reader).lines().map_while(Result::ok) {
                let _ = sender.send(line);
            }
        });
        let boxes = Boxes::new(Engine::load().unwrap(), output, |_| false);
        Self { boxes, reports }
    }

    /// Runs an app until it is over. Answers its last line and how it ended.
    pub fn run(&self, package: &Path, data: &Path) -> (String, Value) {
        let start = Start {
            id: "sanctum.example".into(),
            package: package.into(),
            core: "unused".into(),
            memory_mb: 64,
            reach: None,
            data: Some(data.into()),
            data_mb: Some(64),
        };
        self.boxes.start(start).unwrap();
        let mut last = String::new();
        loop {
            let line = self.reports.recv_timeout(Duration::from_secs(19)).unwrap();
            let mut report: Value = serde_json::from_str(&line).unwrap();
            if let Some(line) = report["log"]["line"].as_str() {
                last = line.into();
            } else if !report["ended"].is_null() {
                return (last, report["ended"].take());
            }
        }
    }
}

/// Changes several rows, a table and its index in each transaction, and says
/// which one is done.
const WORK: &str = "
    const { n } = state();
    for (let i = n + 1; i <= n + 9; i++) {
      q('BEGIN');
      q('INSERT INTO items (id, value) VALUES (?, ?)', [BigInt(i), valueOf(i)]);
      if (i % 3 === 0) q('DELETE FROM items WHERE id = ?', [BigInt(i - 2)]);
      q('UPDATE state SET n = ?', [BigInt(i)]);
      q('COMMIT');
      box.log(`committed ${i}`);
      if (i % 4 === 0) { box.syncDatabase(); box.log(`synced ${i}`); }
    }
    // Every other time it closes its database, which puts all of it on the disk.
    if ((n / 9) % 2) { box.closeDatabase(); box.log(`synced ${n + 9}`); }
    box.end(0, '');";

/// Says which transaction the database is at, once all of it is as it left it.
pub const LOOK: &str = "
    const { n, rows, byValue } = state();
    const wanted = [];
    for (let i = 1; i <= n; i++) if (i % 3 !== 1 || i + 2 > n) wanted.push([i, valueOf(i)]);
    const same = JSON.stringify(rows) === JSON.stringify(wanted);
    q('INSERT INTO items (id, value) VALUES (1000, 1)');
    box.log(JSON.stringify([n, same && byValue === rows.length]));
    box.end(0, '');";

pub fn package(folder: &Path, name: &str, code: &str) -> PathBuf {
    let package = folder.join(name);
    let bundle = format!(
        "const box = sanctumBox;
         const q = (sql, params = []) => box.query(sql, params, 'all').rows;
         const valueOf = (i) => `${{i}}.`.repeat((i * 997) % 3000 + 1);
         const state = () => ({{
           n: q('SELECT n FROM state')[0][0],
           rows: q('SELECT id, value FROM items NOT INDEXED ORDER BY id'),
           byValue: q('SELECT count(value) FROM items INDEXED BY by_value')[0][0],
         }});
         box.listen(() => {{}}); box.openDatabase('migrations'); {code}"
    );
    let journal =
        r#"{"entries":[{"when":1790000000000,"tag":"a"},{"when":1790000000001,"tag":"b"}]}"#;
    let tables = "CREATE TABLE items (id INTEGER PRIMARY KEY, value TEXT);--> statement-breakpoint\nCREATE INDEX by_value ON items (value);";
    let state =
        "CREATE TABLE state (n INTEGER);--> statement-breakpoint\nINSERT INTO state VALUES (0);";
    for (file, text) in [
        ("dist/box.js", bundle.as_str()),
        ("sanctum-app.json", "{}"),
        ("migrations/meta/_journal.json", journal),
        ("migrations/a.sql", tables),
        ("migrations/b.sql", state),
    ] {
        fs::create_dir_all(package.join(file).parent().unwrap()).unwrap();
        fs::write(package.join(file), text).unwrap();
    }
    package
}

type Files = BTreeMap<usize, Vec<u8>>;

fn apply(files: &mut Files, step: &Step) {
    match step {
        Step::Created(file) => drop(files.insert(*file, Vec::new())),
        Step::Wrote(file, at, bytes) => {
            let file = files.entry(*file).or_default();
            let (at, end) = (*at as usize, *at as usize + bytes.len());
            file.resize(file.len().max(end), 0);
            file[at..end].copy_from_slice(bytes);
        }
        Step::Cut(file, size) => files.entry(*file).or_default().truncate(*size as usize),
        Step::Deleted(file) => drop(files.remove(file)),
        Step::Synced(_) | Step::SyncedFolder | Step::Failed | Step::Said(_) => {}
    }
}

/// Always the same numbers, so that a failure happens again.
struct Chance(u64);

impl Chance {
    fn below(&mut self, limit: u64) -> u64 {
        self.0 = self.0 * 48_271 % 2_147_483_647;
        self.0 % limit
    }
}

/// The files as a power cut after these steps may leave them. What was synced
/// is there. Of the rest any part is, in whole sectors, whatever came first.
///
/// Where a folder can't be synced, the system itself sees to what comes and goes
/// in it, as Windows does.
fn after_power_cut(steps: &[Step], syncs_folders: bool, chance: &mut Chance) -> Files {
    let mut files = Files::new();
    for (at, step) in steps.iter().enumerate() {
        let later = &steps[at + 1..];
        let is_kept = match step {
            Step::Wrote(file, ..) | Step::Cut(file, _) => {
                let is_it = |step: &Step| matches!(step, Step::Synced(synced) if synced == file);
                later.iter().any(is_it)
            }
            Step::Created(_) | Step::Deleted(_) => {
                !syncs_folders || later.iter().any(|step| matches!(step, Step::SyncedFolder))
            }
            _ => continue,
        };
        if is_kept {
            apply(&mut files, step);
            continue;
        }
        match step {
            // A file that isn't there takes no writes.
            Step::Wrote(file, ..) | Step::Cut(file, _) if !files.contains_key(file) => {}
            Step::Wrote(file, start, bytes) => {
                for (index, sector) in bytes.chunks(512).enumerate() {
                    if chance.below(2) == 0 {
                        let at = start + index as u64 * 512;
                        apply(&mut files, &Step::Wrote(*file, at, sector.to_vec()));
                    }
                }
            }
            _ if chance.below(2) == 0 => apply(&mut files, step),
            _ => {}
        }
    }
    files
}

/// The transaction the app last said this of.
pub fn last(steps: &[Step], word: &str) -> u64 {
    let said = steps.iter().rev().find_map(|step| match step {
        Step::Said(line) => line.strip_prefix(word)?.trim().parse().ok(),
        _ => None,
    });
    said.unwrap_or(0)
}

/// What a database's files are when something stops its box, and the first and
/// last transaction it may be at.
struct Stopped {
    what: String,
    files: Files,
    at: (u64, u64),
}

fn stopped_at(steps: &[Step], count: usize, chance: &mut Chance) -> Vec<Stopped> {
    let done = &steps[..count];
    let syncs_folders = steps.iter().any(|step| matches!(step, Step::SyncedFolder));
    let mut files = Files::new();
    done.iter().for_each(|step| apply(&mut files, step));
    let committed = last(done, "committed");
    let mut all = vec![Stopped {
        what: format!("killed after step {count}"),
        files: files.clone(),
        at: (committed, committed + 1),
    }];
    if let Some(Step::Wrote(file, at, bytes)) = steps.get(count) {
        let part = bytes[..chance.below(bytes.len() as u64) as usize].to_vec();
        apply(&mut files, &Step::Wrote(*file, *at, part));
        all.push(Stopped {
            what: format!("killed in step {count}"),
            files,
            at: (committed, committed + 1),
        });
    }
    for _ in 0..2 {
        all.push(Stopped {
            what: format!("a power cut after step {count}"),
            files: after_power_cut(done, syncs_folders, chance),
            at: (last(done, "synced"), committed + 1),
        });
    }
    all
}

#[test]
fn a_box_stopped_at_any_step_leaves_its_database_whole() {
    let folder = std::env::temp_dir().join(format!("box-crashes-{}", std::process::id()));
    let work = package(&folder, "work", WORK);
    let look = package(&folder, "look", LOOK);
    let data = folder.join("data").join("app.db");

    let running = Running::new();
    let (steps, ()) = watched(&data, || {
        // The second start finds the first one's log, and closes its database.
        // The third opens one that was closed.
        for transactions in [9, 18, 27] {
            let (said, ended) = running.run(&work, &data);
            assert_eq!(ended["code"], 0, "{ended}");
            assert!(said.ends_with(&transactions.to_string()), "{said}");
        }
    });
    drop(running);
    let count = |is: fn(&Step) -> bool| steps.iter().filter(|step| is(step)).count();
    assert!(count(|step| matches!(step, Step::Wrote(..))) > 200);
    assert!(count(|step| matches!(step, Step::Synced(0))) > 3);
    // The journal of a new database, and the log of one that is closed.
    assert!(count(|step| matches!(step, Step::Deleted(1))) > 0);
    assert!(count(|step| matches!(step, Step::Deleted(2))) > 0);
    let can_sync = fs::File::open(&folder).and_then(|folder| folder.sync_all());
    if can_sync.is_ok() {
        assert!(count(|step| matches!(step, Step::SyncedFolder)) > 3);
    }

    let mut chance = Chance(1);
    let stops: Vec<_> = (0..=steps.len())
        .flat_map(|count| stopped_at(&steps, count, &mut chance))
        .collect();
    let next = AtomicUsize::new(0);
    thread::scope(|scope| {
        for worker in 0..thread::available_parallelism().map_or(4, |cores| cores.get().min(8)) {
            let (stops, next, look, folder) = (&stops, &next, &look, &folder);
            scope.spawn(move || {
                let running = Running::new();
                let data = folder.join(format!("again-{worker}")).join("app.db");
                loop {
                    let at = next.fetch_add(1, Ordering::Relaxed);
                    let Some(stop) = stops.get(at) else { break };
                    let _ = fs::remove_dir_all(data.parent().unwrap());
                    fs::create_dir_all(data.parent().unwrap()).unwrap();
                    for (file, bytes) in &stop.files {
                        let name = ["app.db", "app.db-wal", "app.db-journal"][*file];
                        fs::write(data.with_file_name(name), bytes).unwrap();
                        if let Some(copies) = std::env::var_os(COPIES) {
                            let (first, last) = stop.at;
                            let copy = Path::new(&copies).join(format!("{at} {first} {last}"));
                            fs::create_dir_all(&copy).unwrap();
                            fs::write(copy.join(name), bytes).unwrap();
                        }
                    }
                    let (said, ended) = running.run(look, &data);
                    assert_eq!(ended["code"], 0, "{}: {ended}", stop.what);
                    let said: (u64, bool) = serde_json::from_str(&said).unwrap();
                    let (first, last) = stop.at;
                    assert!(said.1, "{}: at {}, with other rows", stop.what, said.0);
                    assert!(
                        (first..=last).contains(&said.0),
                        "{}: at {}, not {first} to {last}",
                        stop.what,
                        said.0
                    );
                }
            });
        }
    });
    println!("{} ways to stop, over {} steps", stops.len(), steps.len());
    let _ = fs::remove_dir_all(folder);
}
