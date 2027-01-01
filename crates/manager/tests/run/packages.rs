//! The built packages used by the manager tests.

use super::*;

/// The apps built for every test. What each does the stand-in says.
pub(super) const APPS: [&str; 6] = [
    "sanctum.example",
    "sanctum.one",
    "sanctum.two",
    "sanctum.crash",
    "sanctum.victim",
    "sanctum.full",
];
/// The apps the stand-in starts in the program of high priority.
pub(super) const DRIVERS: [&str; 7] = [
    "sanctum.other",
    "sanctum.forger",
    "sanctum.impostor",
    "sanctum.chatter",
    "sanctum.hang",
    "sanctum.mute",
    "sanctum.liar",
];

/// Builds an app into the folder of its id.
pub(super) fn build(folder: &Folder, id: &str, version: &str, permissions: &[&str]) {
    let app = folder.built().join(id);
    std::fs::create_dir_all(app.join("dist")).unwrap();
    let permissions: Vec<_> = permissions.iter().map(|id| json!({ "id": id })).collect();
    let manifest = json!({ "id": id, "version": version, "permissions": permissions });
    std::fs::write(app.join("sanctum-app.json"), manifest.to_string()).unwrap();
    std::fs::write(app.join("dist/box.js"), "").unwrap();
}
