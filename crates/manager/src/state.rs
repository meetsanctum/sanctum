//! What the manager remembers between runs, in a small JSON file.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;

use serde_json::{Map, Value};

/// The host's id, which apps paired with this Sanctum know it by. It is made
/// once and kept in the file at `path`; anything else the file holds stays.
pub fn host_id(path: &Path) -> io::Result<String> {
    let mut state: Map<String, Value> = match fs::read(path) {
        Ok(text) => serde_json::from_slice(&text).map_err(|error| {
            io::Error::new(
                io::ErrorKind::InvalidData,
                format!("{} can't be read: {error}", path.display()),
            )
        })?,
        Err(error) if error.kind() == io::ErrorKind::NotFound => Map::new(),
        Err(error) => return Err(error),
    };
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
}
