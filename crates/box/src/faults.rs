//! A disk that fails: every single use an app's database makes of its files
//! fails once, and the app hears of it, loses nothing that it was told is
//! there, and isn't told that something is saved which isn't.

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, PoisonError};
use std::thread;

use crate::crashes::{LOOK, Running, Step, last, package, watched};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Use {
    Read,
    Write,
    Cut,
    Sync,
    Delete,
    SyncFolder,
}

/// The use that fails, counted from now, and how. Then what it was.
struct Fault {
    left: usize,
    error: ErrorKind,
    hit: Option<Use>,
}

static FAULTS: Mutex<BTreeMap<PathBuf, Fault>> = Mutex::new(BTreeMap::new());

/// Fails where a test said the database's next uses would.
pub fn at(data: Option<&Path>, what: Use) -> io::Result<()> {
    let mut faults = FAULTS.lock().unwrap_or_else(PoisonError::into_inner);
    let Some(fault) = data.and_then(|data| faults.get_mut(data)) else {
        return Ok(());
    };
    if fault.hit.is_some() {
        return Ok(());
    }
    if fault.left == 0 {
        fault.hit = Some(what);
        crate::crashes::add(data, Step::Failed);
        return Err(fault.error.into());
    }
    fault.left -= 1;
    Ok(())
}

/// A part of what a read asked for, as a system may answer.
pub fn less(to: &mut [u8]) -> &mut [u8] {
    let most = (to.len() / 2 + 1).min(to.len());
    &mut to[..most]
}

/// Goes on after a failure, and says what it was told.
const WORK: &str = "
    for (let turn = 0; turn < 8; turn++) {
      try {
        const i = q('SELECT n FROM state')[0][0] + 1;
        q('BEGIN');
        q('INSERT INTO items (id, value) VALUES (?, ?)', [BigInt(i), valueOf(i)]);
        if (i % 3 === 0) q('DELETE FROM items WHERE id = ?', [BigInt(i - 2)]);
        q('UPDATE state SET n = ?', [BigInt(i)]);
        q('COMMIT');
        box.log(`committed ${i}`);
        if (turn % 3 === 2) { box.syncDatabase(); box.log(`synced ${i}`); }
      } catch (error) {
        box.log(`failed ${error.message}`);
        try { if (box.inTransaction()) q('ROLLBACK'); } catch {}
      }
    }
    box.closeDatabase();
    box.end(0, '');";

#[test]
fn a_disk_that_fails_once_is_told_and_loses_nothing() {
    let folder = std::env::temp_dir().join(format!("box-faults-{}", std::process::id()));
    let work = package(&folder, "work", WORK);
    let look = package(&folder, "look", LOOK);
    let next = AtomicUsize::new(0);
    let counts = Mutex::new([0; 6]);
    thread::scope(|scope| {
        for worker in 0..thread::available_parallelism().map_or(4, |cores| cores.get().min(8)) {
            let (work, look, folder) = (&work, &look, &folder);
            let (next, counts) = (&next, &counts);
            scope.spawn(move || {
                let running = Running::new();
                let data = folder.join(format!("data-{worker}")).join("app.db");
                loop {
                    let turn = next.fetch_add(1, Ordering::Relaxed);
                    // Two failures at each use, until there is no such use.
                    let (left, error) = match turn % 2 {
                        0 => (turn / 2, ErrorKind::Other),
                        _ => (turn / 2, ErrorKind::StorageFull),
                    };
                    let _ = fs::remove_dir_all(data.parent().unwrap());
                    let fault = Fault {
                        left,
                        error,
                        hit: None,
                    };
                    FAULTS.lock().unwrap().insert(data.clone(), fault);
                    let (steps, (_, ended)) = watched(&data, || running.run(work, &data));
                    let fault = FAULTS.lock().unwrap().remove(&data).unwrap();
                    let Some(hit) = fault.hit else { break };
                    counts.lock().unwrap()[hit as usize] += 1;

                    let what = format!("{hit:?} {left}, {error:?}: {ended}");
                    let wanted = match (error, hit) {
                        (ErrorKind::StorageFull, Use::Read) => "disk I/O error",
                        (ErrorKind::StorageFull, _) => "The disk is full",
                        _ => "disk I/O error",
                    };
                    let mut failures: Vec<_> = steps
                        .iter()
                        .filter_map(|step| match step {
                            Step::Said(line) => line.strip_prefix("failed "),
                            _ => None,
                        })
                        .collect();
                    // One while the database opened ends this app.
                    let reason = ended["reason"].as_str().unwrap();
                    if ended["code"] != 0 {
                        failures.push(reason.strip_prefix("Error: ").unwrap());
                    }
                    for failure in &failures {
                        let known = [wanted, "disk I/O error"];
                        assert!(known.contains(failure), "{what}: {failure}");
                    }
                    // Whatever comes after a failed sync isn't saved, and no
                    // sync says it is.
                    if matches!(hit, Use::Sync | Use::SyncFolder) {
                        let failed = steps
                            .iter()
                            .position(|step| matches!(step, Step::Failed))
                            .unwrap();
                        let after = &steps[failed..];
                        assert_eq!(last(after, "synced"), 0, "{what}");
                    }

                    let committed = last(&steps, "committed");
                    let (said, ended) = running.run(look, &data);
                    assert_eq!(ended["code"], 0, "{what}, then {ended}");
                    let (n, is_whole): (u64, bool) = serde_json::from_str(&said).unwrap();
                    assert!(is_whole, "{what}: other rows");
                    // Told that it failed, it isn't there; told that it's
                    // committed, it is.
                    assert_eq!(n, committed, "{what}: {failures:?}");
                }
            });
        }
    });
    let counts = counts.into_inner().unwrap();
    println!("Failed reads, writes, cuts, syncs, deletes and folder syncs: {counts:?}");
    assert!(counts[Use::Read as usize] > 5 && counts[Use::Write as usize] > 50);
    assert!(counts[Use::Sync as usize] > 5);
    assert!(counts[Use::Cut as usize] > 0 && counts[Use::Delete as usize] > 0);
    assert!(counts[Use::SyncFolder as usize] > 0);
    let _ = fs::remove_dir_all(folder);
}
