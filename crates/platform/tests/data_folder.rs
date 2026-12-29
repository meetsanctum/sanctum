//! Default paths are checked in separate processes so environment changes
//! cannot affect another test.

use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;

use sanctum_platform::data_folder;

#[test]
fn default_path_in_child() {
    let Some(expected) = env::var_os("EXPECTED_DATA_FOLDER") else {
        return;
    };
    assert_eq!(
        data_folder::default_path().unwrap(),
        PathBuf::from(expected)
    );
}

fn check_path(home: &Path, data: Option<&Path>, expected: &Path) {
    let mut child = Command::new(env::current_exe().unwrap());
    child
        .args(["--exact", "default_path_in_child", "--nocapture"])
        .env("HOME", home)
        .env("EXPECTED_DATA_FOLDER", expected)
        .env_remove("XDG_DATA_HOME")
        .env_remove("LOCALAPPDATA");
    if let Some(data) = data {
        child.env("XDG_DATA_HOME", data).env("LOCALAPPDATA", data);
    }
    let output = child.output().unwrap();
    assert!(
        output.status.success(),
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}

#[cfg(unix)]
#[test]
fn the_default_path_uses_the_home_and_only_an_absolute_data_override() {
    let home = env::temp_dir().join("sanctum-home");
    let data = env::temp_dir().join("sanctum-data");
    let fallback = if cfg!(target_os = "macos") {
        home.join("Library/Application Support/Sanctum")
    } else {
        home.join(".local/share/sanctum")
    };
    let overridden = if cfg!(target_os = "macos") {
        fallback.clone()
    } else {
        data.join("sanctum")
    };

    check_path(&home, Some(&data), &overridden);
    check_path(&home, Some(Path::new("relative-data")), &fallback);
    check_path(&home, None, &fallback);
}

#[cfg(windows)]
#[test]
fn the_default_path_uses_local_app_data() {
    let home = env::temp_dir().join("sanctum-home");
    let data = env::temp_dir().join("sanctum-local-app-data");
    check_path(&home, Some(&data), &data.join("Sanctum"));
}
