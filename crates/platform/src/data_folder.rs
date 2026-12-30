//! The folder that holds what Sanctum keeps on this machine.

use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};

use crate::sys;

/// Where the data folder is unless the caller chooses another:
/// `~/Library/Application Support/Sanctum` on macOS, `sanctum` in the XDG data
/// folder on Linux and `%LOCALAPPDATA%\Sanctum` on Windows.
pub fn default_path() -> io::Result<PathBuf> {
    sys::data_folder::default_path()
}

/// Creates the folder at `path`, with any folders above it, readable only by
/// the person running this. A folder that is already there is closed to
/// everyone else too.
pub fn create(path: impl AsRef<Path>) -> io::Result<()> {
    sys::data_folder::create(path.as_ref())
}

/// Makes a new file at `path` that only the person running this can read,
/// wherever it is copied to with its rights. A file already there is replaced.
pub fn private_file(path: impl AsRef<Path>) -> io::Result<File> {
    let path = path.as_ref();
    match std::fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => sys::data_folder::private_file(path),
    }
}

/// Persists the entries in a folder, where the system requires it. A file
/// system that can't do that for a folder is no error.
pub fn sync(path: &Path) -> io::Result<()> {
    sys::data_folder::sync(path)
}
