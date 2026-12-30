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

pub fn sync(path: &Path) -> io::Result<()> {
    unless_unable(fs::File::open(path)?.sync_all())
}

/// Some file systems can't sync a folder at all, network shares among them, and
/// say so with one of these two. That is no reason not to write there. Every
/// other error is a disk that failed.
fn unless_unable(synced: io::Result<()>) -> io::Result<()> {
    match synced {
        Err(error) if matches!(error.raw_os_error(), Some(libc::EINVAL | libc::ENOTSUP)) => Ok(()),
        synced => synced,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_that_cannot_be_synced_is_no_failure() {
        let after = |code| unless_unable(Err(io::Error::from_raw_os_error(code)));
        after(libc::EINVAL).unwrap();
        after(libc::ENOTSUP).unwrap();
        for code in [libc::EIO, libc::ENOSPC, libc::EDQUOT, libc::EROFS] {
            assert_eq!(after(code).unwrap_err().raw_os_error(), Some(code));
        }

        sync(&std::env::temp_dir()).unwrap();
        let missing = sync(Path::new("/no such folder")).unwrap_err();
        assert_eq!(missing.kind(), io::ErrorKind::NotFound);
    }

    #[test]
    fn a_file_system_that_cannot_sync_folders_is_no_failure() {
        // Neither of these is on a disk.
        let (folder, code) = if cfg!(target_os = "macos") {
            (Path::new("/dev"), libc::ENOTSUP)
        } else {
            (Path::new("/proc"), libc::EINVAL)
        };
        let error = fs::File::open(folder).unwrap().sync_all().unwrap_err();
        assert_eq!(error.raw_os_error(), Some(code));
        sync(folder).unwrap();
    }
}
