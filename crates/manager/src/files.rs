//! The manager's small JSON files. Each is written through another file and a
//! rename, and waits for the disk, so that a crash or a power cut leaves the
//! old one or the new one.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;

use sanctum_platform::data_folder;
use serde::Serialize;
use serde::de::DeserializeOwned;

/// Reads the file at `path`, if there is one. What it says of a damaged one
/// quotes nothing from it, as it may hold a key.
pub fn read<T: DeserializeOwned>(path: &Path) -> io::Result<Option<T>> {
    let text = match fs::read(path) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    serde_json::from_slice(&text).map(Some).map_err(|error| {
        damaged(
            path,
            &format!("line {}, column {}", error.line(), error.column()),
        )
    })
}

/// That the file at `path` isn't what was written there.
pub fn damaged(path: &Path, why: &str) -> io::Error {
    let message = format!("{} is damaged: {why}", path.display());
    io::Error::new(io::ErrorKind::InvalidData, message)
}

/// Writes the file at `path`, for the person running this alone.
pub fn write(path: &Path, value: &impl Serialize) -> io::Result<()> {
    let partial = path.with_extension("json.partial");
    let file = data_folder::private_file(&partial)?;
    write_json(&file, value)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&partial, path)?;
    if let Some(folder) = path.parent() {
        sync_folder(folder);
    }
    Ok(())
}

fn write_json(writer: impl Write, value: &impl Serialize) -> io::Result<()> {
    let mut writer = io::BufWriter::new(writer);
    serde_json::to_writer_pretty(&mut writer, value)?;
    writer.write_all(b"\n")?;
    writer.flush()
}

/// Waits until what was renamed or removed in `folder` is on the disk. Only
/// some systems open a folder to sync it.
pub fn sync_folder(folder: &Path) {
    if let Ok(folder) = File::open(folder) {
        let _ = folder.sync_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_failed_buffered_write_is_reported() {
        struct Fails;

        impl Write for Fails {
            fn write(&mut self, _: &[u8]) -> io::Result<usize> {
                Err(io::Error::other("no room"))
            }

            fn flush(&mut self) -> io::Result<()> {
                Ok(())
            }
        }

        assert!(write_json(Fails, &serde_json::json!({ "saved": true })).is_err());
    }
}
