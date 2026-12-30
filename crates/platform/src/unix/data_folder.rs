use std::fs::{self, DirBuilder, File, OpenOptions, Permissions};
use std::io;
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};

pub fn default_path() -> io::Result<PathBuf> {
    let home = || {
        std::env::home_dir()
            .filter(|home| home.is_absolute())
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "there is no home folder"))
    };
    if cfg!(target_os = "macos") {
        return Ok(home()?.join("Library/Application Support/Sanctum"));
    }
    // XDG ignores a relative XDG_DATA_HOME.
    let data = match std::env::var_os("XDG_DATA_HOME").map(PathBuf::from) {
        Some(data) if data.is_absolute() => data,
        _ => home()?.join(".local/share"),
    };
    Ok(data.join("sanctum"))
}

pub fn create(path: &Path) -> io::Result<()> {
    DirBuilder::new().recursive(true).mode(0o700).create(path)?;
    // SAFETY: geteuid has no arguments and cannot fail.
    if fs::metadata(path)?.uid() != unsafe { libc::geteuid() } {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            format!("{} belongs to someone else", path.display()),
        ));
    }
    fs::set_permissions(path, Permissions::from_mode(0o700))
}

pub fn private_file(path: &Path) -> io::Result<File> {
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)
}
