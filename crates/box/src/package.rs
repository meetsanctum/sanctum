//! The files of an app's package.

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::Path;

use crate::ending::Ending;

/// Reads a file of an app's package, which the app's maker packed: a link in
/// it that leads out of the package would hand the app someone else's file.
pub fn read(package: &Path, name: &str, limit: u64) -> Result<Vec<u8>, Ending> {
    let failed = |error: io::Error| Ending::failed(format!("Its package's {name}: {error}"));
    let package = package.canonicalize().map_err(failed)?;
    let path = package.join(name).canonicalize().map_err(failed)?;
    if !path.starts_with(&package) {
        return Err(Ending::failed(format!(
            "Its {name} leads out of its package"
        )));
    }
    // Before opening it: opening a pipe would wait for its other end.
    if !fs::metadata(&path).map_err(failed)?.is_file() {
        return Err(Ending::failed(format!("Its {name} isn't a file")));
    }
    let mut bytes = Vec::new();
    File::open(&path)
        .and_then(|file| file.take(limit + 1).read_to_end(&mut bytes))
        .map_err(failed)?;
    if bytes.len() as u64 > limit {
        let limit = limit / 1024 / 1024;
        return Err(Ending::failed(format!("Its {name} is over {limit} MB")));
    }
    Ok(bytes)
}
