//! What the manager remembers between runs, in a small JSON file.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde_json::{Map, Value};

/// Held while the file is read and written again, so that no change is lost.
static CHANGING: Mutex<()> = Mutex::new(());

fn changing() -> MutexGuard<'static, ()> {
    CHANGING.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What the file at `path` holds: nothing before it is first written.
fn read(path: &Path) -> io::Result<Map<String, Value>> {
    match fs::read(path) {
        Ok(text) => serde_json::from_slice(&text).map_err(|error| {
            io::Error::new(
                io::ErrorKind::InvalidData,
                format!("{} can't be read: {error}", path.display()),
            )
        }),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Map::new()),
        Err(error) => Err(error),
    }
}

/// Whether the host is claimed and the home's id, as the core last reported
/// them: unclaimed and none before it first did.
pub fn home(path: &Path) -> io::Result<(bool, Option<String>)> {
    let state = read(path)?;
    let claimed = state.get("claimed").and_then(Value::as_bool);
    let home_id = state.get("homeId").and_then(Value::as_str);
    Ok((claimed.unwrap_or(false), home_id.map(str::to_owned)))
}

/// Keeps what the core reports, leaving the disk alone where it has it. Where
/// the host was claimed and no longer is, `reset` runs first: should it fail,
/// nothing is kept, and the next report runs it again.
pub fn keep_home(
    path: &Path,
    claimed: bool,
    home_id: &str,
    reset: impl FnOnce() -> io::Result<()>,
) -> io::Result<()> {
    let _changing = changing();
    let mut state = read(path)?;
    if !claimed && state.get("claimed") == Some(&Value::Bool(true)) {
        reset()?;
    }
    let (claimed, home_id) = (Value::from(claimed), Value::from(home_id));
    if state.get("claimed") == Some(&claimed) && state.get("homeId") == Some(&home_id) {
        return Ok(());
    }
    state.insert("claimed".into(), claimed);
    state.insert("homeId".into(), home_id);
    write(path, &Value::Object(state))
}

/// The host's id, which apps paired with this Sanctum know it by. It is made
/// once and kept in the file at `path`; anything else the file holds stays.
pub fn host_id(path: &Path) -> io::Result<String> {
    let _changing = changing();
    let mut state = read(path)?;
    if let Some(Value::String(id)) = state.get("hostId") {
        return Ok(id.clone());
    }
    let id = random_id()?;
    state.insert("hostId".into(), id.clone().into());
    write(path, &Value::Object(state))?;
    Ok(id)
}

/// A random UUID (version 4).
pub fn random_id() -> io::Result<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|error| io::Error::other(error.to_string()))?;
    bytes[6] = bytes[6] & 0x0f | 0x40;
    bytes[8] = bytes[8] & 0x3f | 0x80;
    let hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    Ok(format!(
        "{}-{}-{}-{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..]
    ))
}

/// Writes through another file and a rename, and waits for the disk, so that a
/// crash or a power cut leaves the old file or the new one.
fn write(path: &Path, value: &Value) -> io::Result<()> {
    let partial = path.with_extension("json.partial");
    let mut file = File::create(&partial)?;
    writeln!(file, "{value:#}")?;
    file.sync_all()?;
    drop(file);
    fs::rename(&partial, path)?;
    // Only some systems open a folder to sync it.
    if let Some(folder) = path.parent().and_then(|folder| File::open(folder).ok()) {
        let _ = folder.sync_all();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_id_is_made_once_and_the_rest_of_the_file_stays() {
        let path = std::env::temp_dir().join(format!("sm-state-{}", std::process::id()));
        fs::write(&path, r#"{"claimed": true}"#).unwrap();

        let id = host_id(&path).unwrap();

        assert_eq!(host_id(&path).unwrap(), id);
        assert_eq!(id.len(), 36);
        assert_eq!(&id[14..15], "4");
        assert!(fs::read_to_string(&path).unwrap().contains("claimed"));
        fs::write(&path, "half a fi").unwrap();
        assert_eq!(
            host_id(&path).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn a_reset_that_fails_is_tried_again_with_the_next_report() {
        let path = std::env::temp_dir().join(format!("sm-reset-{}", std::process::id()));
        let keep = |claimed, reset: &dyn Fn() -> io::Result<()>| {
            keep_home(&path, claimed, "test-home-0001", reset)
        };
        let fails = || Err(io::Error::other("the disk is full"));
        let resets = std::cell::Cell::new(0);
        let works = || {
            resets.set(resets.get() + 1);
            Ok(())
        };

        keep(true, &fails).unwrap();
        assert!(keep(false, &fails).is_err());
        assert!(home(&path).unwrap().0);
        keep(false, &works).unwrap();
        keep(false, &works).unwrap();

        assert_eq!(resets.get(), 1);
        assert!(!home(&path).unwrap().0);
        fs::remove_file(path).unwrap();
    }
}
