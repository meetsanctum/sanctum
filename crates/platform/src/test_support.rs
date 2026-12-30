//! File-system setup for tests in other crates.

use std::io;
use std::path::Path;

/// Makes a link to an existing file or folder. Returns false where the
/// system requires rights the test does not have to create links.
pub fn link(target: impl AsRef<Path>, path: impl AsRef<Path>) -> io::Result<bool> {
    let (target, path) = (target.as_ref(), path.as_ref());
    #[cfg(unix)]
    let result = std::os::unix::fs::symlink(target, path);
    #[cfg(windows)]
    let result = if target.is_dir() {
        std::os::windows::fs::symlink_dir(target, path)
    } else {
        std::os::windows::fs::symlink_file(target, path)
    };
    match result {
        Err(error) if error.kind() == io::ErrorKind::PermissionDenied => Ok(false),
        result => result.map(|()| true),
    }
}

/// Checks a private file's own permission bits where the system has them.
/// On Windows its rights come from the data folder, checked by this crate's
/// access-list tests.
pub fn assert_private_file(path: impl AsRef<Path>) {
    let about = std::fs::metadata(path).unwrap();
    assert!(about.is_file());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(about.permissions().mode() & 0o777, 0o600);
    }
}
