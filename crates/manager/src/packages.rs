//! The packages of the apps this home can run, made from a folder of built
//! apps: `packages/<app id>/<folder>/` holds what a box and the core read of an
//! app, and nothing else of it. The folder's name says which build it is, by
//! the app's version and by what is in its files, so another build is another
//! folder and the core never sees one change.
//!
//! What was built is someone else's: each file is opened once, no link is
//! followed, and what was read is what is written and named. A package appears
//! by a rename, whole. A crash or a power cut can leave one that isn't, so
//! every start compares what is there with what was built, which also saves
//! waiting for the disk.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use sanctum_platform::no_links::{Folder, Opened};
use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::apps::{AppId, remove};
use crate::groups::{Priority, written};
use crate::say;

const MANIFEST: &str = "sanctum-app.json";
const BUNDLE: &str = "dist/box.js";
/// Where a package is written before it has its name, which no app's folder
/// has.
const PARTIAL: &str = ".partial";

/// What one package may hold, far above any app's.
const FILES: usize = 1_000;
const BYTES: u64 = 64 * 1024 * 1024;
/// Folders within folders.
const DEPTH: usize = 8;
/// The longest version that names a folder.
const VERSION_BYTES: usize = 64;

/// The app that is part of Sanctum itself: what people press waits for it.
const MOODS: &str = "sanctum.moods";
/// What an app that connects devices asks for.
const CONNECTS_DEVICES: &str = "devices.register";

/// An app's package, laid out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Package {
    pub version: String,
    /// The name of its folder, which says which build it is.
    pub folder: String,
    pub path: PathBuf,
    /// Which of the two programs it runs in.
    pub priority: Priority,
}

/// The packages laid out, by their apps' ids.
pub type Packages = BTreeMap<String, Package>;

/// What the manager reads of a manifest.
#[derive(Deserialize)]
struct Manifest {
    id: String,
    version: String,
    migrations: Option<String>,
    #[serde(default)]
    permissions: Vec<Permission>,
}

#[derive(Deserialize)]
struct Permission {
    id: String,
}

/// A package's files by their paths in it, with `/` between, and what is in
/// them.
#[derive(Default, PartialEq)]
struct Files {
    files: BTreeMap<String, Vec<u8>>,
    bytes: u64,
}

/// Lays out in `packages` what is built in the folder `built`, one folder for
/// each app, and removes every other package. An app that can't be used is left
/// out, and why is said.
pub fn lay_out(built: &Path, packages: &Path) -> io::Result<Packages> {
    let apps = Folder::open(built)
        .map_err(|error| io::Error::new(error.kind(), format!("{}: {error}", built.display())))?;
    let mut laid_out = Packages::new();
    for name in apps.names()? {
        let opened = apps.get(&name);
        let name = written(&name.to_string_lossy());
        let app = match opened {
            Ok(Opened::Folder(app)) => app,
            // Such as a note beside the apps.
            Ok(Opened::File(_)) => continue,
            Err(error) => {
                say!("left out the app in {name}: {error}");
                continue;
            }
        };
        let added = read(&app).and_then(|(id, manifest, files)| {
            if laid_out.contains_key(id.as_str()) {
                return Err(format!("{} is there already", id.as_str()));
            }
            let package = put(packages, &id, &manifest, &files)
                .map_err(|error| format!("its package couldn't be written: {error}"))?;
            laid_out.insert(id.as_str().into(), package);
            Ok(())
        });
        if let Err(why) = added {
            say!("left out the app in {name}: {why}");
        }
    }
    remove_others(packages, &laid_out)?;
    Ok(laid_out)
}

/// Reads what a package takes from the folder of a built app.
fn read(app: &Folder) -> Result<(AppId, Manifest, Files), String> {
    let mut files = Files::default();
    if !files.add(app, MANIFEST)? {
        return Err(format!("it has no {MANIFEST}"));
    }
    // Without quoting the manifest, which may hold anything.
    let manifest: Manifest = serde_json::from_slice(&files.files[MANIFEST]).map_err(|error| {
        let (line, column) = (error.line(), error.column());
        format!("its {MANIFEST} is no manifest: line {line}, column {column}")
    })?;
    let id = AppId::parse(&manifest.id).ok_or("its manifest has no app's id")?;
    if !names_a_version(&manifest.version) {
        return Err("its manifest's version can't name a folder".into());
    }
    if !files.add(app, BUNDLE)? {
        return Err(format!("{} has no {BUNDLE} to run in a box", manifest.id));
    }
    // The box reads the statements and their order, and no more.
    if let Some(folder) = &manifest.migrations {
        let order = format!("{folder}/meta/_journal.json");
        let is_needed = |path: &str| path.ends_with(".sql") || path == order;
        if !files.add_folder(app, folder, &is_needed)? {
            return Err(format!("it has no {folder}"));
        }
    }
    files.add_folder(app, "pages", &|_| true)?;
    for name in app.names().map_err(|error| error.to_string())? {
        let name = name.to_string_lossy();
        if ["LICENSE", "LICENCE", "NOTICE", "COPYING"]
            .iter()
            .any(|start| name.starts_with(start))
        {
            files.add(app, &name)?;
        }
    }
    Ok((id, manifest, files))
}

impl Files {
    /// Reads the file at `path` in the folder. False if there is none.
    fn add(&mut self, folder: &Folder, path: &str) -> Result<bool, String> {
        match open(folder, path)? {
            None => Ok(false),
            Some(Opened::File(file)) => self.take(path.into(), file).map(|()| true),
            Some(Opened::Folder(_)) => Err(format!("its {path} is a folder")),
        }
    }

    /// Reads the files in the folder at `path` whose paths `is_needed` says yes
    /// to. False if there is no such folder.
    fn add_folder(
        &mut self,
        folder: &Folder,
        path: &str,
        is_needed: &impl Fn(&str) -> bool,
    ) -> Result<bool, String> {
        match open(folder, path)? {
            None => Ok(false),
            Some(Opened::Folder(found)) => self
                .walk(&found, &format!("{path}/"), is_needed, DEPTH)
                .map(|()| true),
            Some(Opened::File(_)) => Err(format!("its {path} is a file")),
        }
    }

    /// As [`Files::add_folder`], for an open folder whose files' paths start
    /// with `above`.
    fn walk(
        &mut self,
        folder: &Folder,
        above: &str,
        is_needed: &impl Fn(&str) -> bool,
        depth: usize,
    ) -> Result<(), String> {
        if depth == 0 {
            return Err(format!("its {above} goes too deep"));
        }
        for name in folder.names().map_err(|error| error.to_string())? {
            let name = name.to_string_lossy();
            // What a system or an editor leaves, such as `.DS_Store`.
            if name.starts_with('.') {
                continue;
            }
            let path = format!("{above}{name}");
            if !is_plain(&name) {
                return Err(format!("its {path:?} has a name it may not have"));
            }
            match folder.get(&*name) {
                Ok(Opened::Folder(inner)) => {
                    self.walk(&inner, &format!("{path}/"), is_needed, depth - 1)?;
                }
                Ok(Opened::File(file)) if is_needed(&path) => self.take(path, file)?,
                Ok(Opened::File(_)) => {}
                Err(error) => return Err(format!("its {path}: {error}")),
            }
        }
        Ok(())
    }

    fn take(&mut self, path: String, file: fs::File) -> Result<(), String> {
        let left = BYTES - self.bytes;
        let mut contents = Vec::new();
        file.take(left + 1)
            .read_to_end(&mut contents)
            .map_err(|error| format!("its {path}: {error}"))?;
        if contents.len() as u64 > left || self.files.len() >= FILES {
            return Err("it has more in it than an app may have".into());
        }
        self.bytes += contents.len() as u64;
        self.files.insert(path, contents);
        Ok(())
    }

    /// Tells one build from another.
    fn digest(&self) -> String {
        let mut digest = Sha256::new();
        for (path, contents) in &self.files {
            // Lengths first, so that no two packages read the same.
            digest.update((path.len() as u64).to_be_bytes());
            digest.update((contents.len() as u64).to_be_bytes());
            digest.update(path);
            digest.update(contents);
        }
        let digest = digest.finalize();
        digest[..8].iter().fold(String::new(), |mut text, byte| {
            let _ = write!(text, "{byte:02x}");
            text
        })
    }

    fn write(&self, folder: &Path) -> io::Result<()> {
        for (path, contents) in &self.files {
            let path = folder.join(path);
            if let Some(above) = path.parent() {
                fs::create_dir_all(above)?;
            }
            fs::write(path, contents)?;
        }
        Ok(())
    }
}

/// Opens what is at `path`, a step at a time, each a plain name. None if there
/// is nothing.
fn open(folder: &Folder, path: &str) -> Result<Option<Opened>, String> {
    let mut opened: Option<Opened> = None;
    let mut end = 0;
    for name in path.split('/') {
        if !is_plain(name) {
            return Err(format!("{path:?} leads out of it"));
        }
        let from = match &opened {
            None => folder,
            Some(Opened::Folder(inner)) => inner,
            Some(Opened::File(_)) => return Err(format!("its {} is a file", &path[..end])),
        };
        end += name.len() + usize::from(end > 0);
        opened = match from.get(name) {
            Ok(next) => Some(next),
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(format!("its {}: {error}", &path[..end])),
        };
    }
    Ok(opened)
}

/// Whether a file or folder may have this name, which leads nowhere else on
/// any system: letters, digits, dots, hyphens and underscores, and no dot
/// first. The core serves only pages with such names.
fn is_plain(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !name.ends_with('.')
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_'))
}

fn names_a_version(version: &str) -> bool {
    version.len() <= VERSION_BYTES
        && version.starts_with(|first: char| first.is_ascii_alphanumeric())
        && !version.contains("..")
        && version
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'+' | b'-'))
}

/// Puts a package where the core finds it, unless it is there.
fn put(packages: &Path, id: &AppId, manifest: &Manifest, files: &Files) -> io::Result<Package> {
    let folder = format!("{}+{}", manifest.version, files.digest());
    let app = packages.join(id.as_str());
    let path = app.join(&folder);
    if !is_whole(packages, id, &folder, files) {
        // A link in the place of the app's folder goes itself.
        if fs::symlink_metadata(&app).is_ok_and(|about| !about.is_dir()) {
            remove(&app)?;
        }
        let partial = app.join(PARTIAL);
        remove(&partial)?;
        remove(&path)?;
        let written = fs::create_dir_all(&partial)
            .and_then(|()| files.write(&partial))
            .and_then(|()| fs::rename(&partial, &path));
        if let Err(error) = written {
            let _ = remove(&partial);
            return Err(error);
        }
    }
    let connects_devices = manifest
        .permissions
        .iter()
        .any(|permission| permission.id == CONNECTS_DEVICES);
    Ok(Package {
        version: manifest.version.clone(),
        folder,
        path,
        priority: if connects_devices || id.as_str() == MOODS {
            Priority::High
        } else {
            Priority::Background
        },
    })
}

/// Whether the package is there with these files and no others.
fn is_whole(packages: &Path, id: &AppId, folder: &str, files: &Files) -> bool {
    let read = || {
        let Opened::Folder(app) = Folder::open(packages).ok()?.get(id.as_str()).ok()? else {
            return None;
        };
        let Opened::Folder(package) = app.get(folder).ok()? else {
            return None;
        };
        let mut found = Files::default();
        found.walk(&package, "", &|_| true, DEPTH + 1).ok()?;
        Some(found)
    };
    read().is_some_and(|found| found == *files)
}

/// Removes every folder that isn't one of `kept`.
fn remove_others(packages: &Path, kept: &Packages) -> io::Result<()> {
    for app in fs::read_dir(packages)? {
        let app = app?.path();
        let id = app.file_name().unwrap_or_default().to_string_lossy();
        let Some(package) = kept.get(&*id) else {
            forget(&app);
            continue;
        };
        for folder in fs::read_dir(&app)? {
            let folder = folder?.path();
            if folder != package.path {
                forget(&folder);
            }
        }
    }
    Ok(())
}

/// Removes a folder. One that can't be is in nobody's way.
fn forget(folder: &Path) {
    if let Err(error) = remove(folder) {
        say!("couldn't remove {}: {error}", folder.display());
    }
}

#[cfg(test)]
mod tests {
    use sanctum_platform::test_support::link;
    use serde_json::json;

    use super::*;

    const APP: &str = "sanctum.example";

    /// A folder of built apps, and one of packages.
    struct Home(PathBuf);

    impl Home {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("sm-pack-{}-{name}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            for folder in ["built", "packages", "outside"] {
                fs::create_dir_all(path.join(folder)).unwrap();
            }
            fs::write(path.join("outside/secret"), "someone else's").unwrap();
            Self(path)
        }

        /// Builds an app into the folder `name`.
        fn build(&self, name: &str, id: &str, permissions: &[&str]) -> PathBuf {
            let app = self.0.join("built").join(name);
            let permissions: Vec<_> = permissions.iter().map(|id| json!({ "id": id })).collect();
            let manifest = json!({
                "id": id, "version": "1.2.0", "migrations": "migrations",
                "permissions": permissions, "icon": { "glyph": "sun" },
            });
            for (path, contents) in [
                (MANIFEST, manifest.to_string().as_str()),
                (BUNDLE, "the bundle"),
                ("dist/index.js", "for a container"),
                ("migrations/0000_first.sql", "CREATE"),
                ("migrations/meta/_journal.json", "{}"),
                ("migrations/meta/0000_snapshot.json", "{}"),
                ("pages/pages.json", "{}"),
                ("pages/fonts/one.woff2", "font"),
                ("pages/.DS_Store", "Finder's"),
                ("LICENSE", "the licence"),
                ("package.json", "{}"),
                ("src/index.ts", "the source"),
            ] {
                let path = app.join(path);
                fs::create_dir_all(path.parent().unwrap()).unwrap();
                fs::write(path, contents).unwrap();
            }
            app
        }

        fn lay_out(&self) -> Packages {
            lay_out(&self.0.join("built"), &self.packages()).unwrap()
        }

        fn packages(&self) -> PathBuf {
            self.0.join("packages")
        }

        /// The files under `packages`, by their paths there.
        fn files(&self) -> Vec<String> {
            let mut found = Vec::new();
            let mut folders = vec![self.packages()];
            while let Some(folder) = folders.pop() {
                for entry in fs::read_dir(folder).unwrap() {
                    let entry = entry.unwrap();
                    if entry.file_type().unwrap().is_dir() {
                        folders.push(entry.path());
                    } else {
                        let path = entry.path();
                        let path = path.strip_prefix(self.packages()).unwrap();
                        found.push(path.to_string_lossy().replace('\\', "/"));
                    }
                }
            }
            found.sort();
            found
        }
    }

    impl Drop for Home {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_package_holds_what_a_box_and_the_core_read_and_nothing_else() {
        let home = Home::new("whole");
        home.build("example", APP, &["places.read"]);

        let packages = home.lay_out();

        let package = &packages[APP];
        assert_eq!(package.version, "1.2.0");
        let build = package.folder.strip_prefix("1.2.0+").unwrap();
        assert!(build.len() == 16 && build.bytes().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(
            package.path,
            home.packages().join(APP).join(&package.folder)
        );
        let root = format!("{APP}/{}/", package.folder);
        let files = home.files();
        let files: Vec<_> = files
            .iter()
            .map(|path| path.strip_prefix(&root).unwrap())
            .collect();
        assert_eq!(
            files,
            [
                "LICENSE",
                "dist/box.js",
                "migrations/0000_first.sql",
                "migrations/meta/_journal.json",
                "pages/fonts/one.woff2",
                "pages/pages.json",
                "sanctum-app.json",
            ]
        );
        let bundle = fs::read_to_string(package.path.join(BUNDLE)).unwrap();
        assert_eq!(bundle, "the bundle");
    }

    #[test]
    fn another_build_is_another_folder_and_the_one_before_goes() {
        let home = Home::new("builds");
        let app = home.build("example", APP, &[]);
        home.build("other", "sanctum.other", &[]);
        let first = home.lay_out();
        assert_eq!(home.lay_out(), first);

        fs::write(app.join(BUNDLE), "another bundle").unwrap();
        fs::remove_dir_all(home.0.join("built/other")).unwrap();
        let second = home.lay_out();

        assert_ne!(second[APP].folder, first[APP].folder);
        assert!(!first[APP].path.exists());
        let ids: Vec<_> = fs::read_dir(home.packages()).unwrap().collect();
        assert_eq!(ids.len(), 1);
    }

    #[test]
    fn what_a_crash_or_someone_else_left_is_made_whole_again() {
        let home = Home::new("mended");
        home.build("example", APP, &[]);
        let packages = home.lay_out();
        let path = &packages[APP].path;
        let files = home.files();
        let partial = home.packages().join(APP).join(PARTIAL);
        let leave: [&dyn Fn(); 5] = [
            // A power cut before the contents were on the disk.
            &|| fs::write(path.join(BUNDLE), "").unwrap(),
            &|| fs::remove_file(path.join("pages/pages.json")).unwrap(),
            &|| fs::write(path.join("pages/more.js"), "").unwrap(),
            // Killed while it wrote.
            &|| {
                fs::create_dir_all(partial.join("dist")).unwrap();
                fs::write(partial.join(BUNDLE), "the bun").unwrap();
                fs::remove_dir_all(path).unwrap();
            },
            &|| {
                fs::remove_dir_all(home.packages().join(APP)).unwrap();
                fs::write(home.packages().join(APP), "a file").unwrap();
            },
        ];
        for leave in leave {
            leave();
            assert_eq!(home.lay_out(), packages);
            assert_eq!(home.files(), files);
        }
    }

    #[test]
    fn a_link_in_the_place_of_a_package_goes_and_what_it_leads_to_stays() {
        let home = Home::new("swapped");
        home.build("example", APP, &[]);
        let packages = home.lay_out();
        let path = &packages[APP].path;
        // The very same files, but elsewhere.
        let elsewhere = home.0.join("outside/package");
        for swapped in [path.clone(), home.packages().join(APP)] {
            fs::rename(&swapped, &elsewhere).unwrap();
            if !link(&elsewhere, &swapped).unwrap() {
                return;
            }

            assert_eq!(home.lay_out(), packages);

            assert!(fs::symlink_metadata(&swapped).unwrap().is_dir());
            assert!(elsewhere.exists());
            fs::remove_dir_all(&elsewhere).unwrap();
        }
    }

    #[test]
    fn an_app_with_a_link_in_it_is_left_out_and_the_others_are_not() {
        let secret = |home: &Home| home.0.join("outside/secret");
        for at in [
            MANIFEST,
            BUNDLE,
            "migrations/0001_more.sql",
            "pages/more.js",
            "LICENSE",
        ] {
            let home = Home::new("links");
            let app = home.build("example", APP, &[]);
            home.build("other", "sanctum.other", &[]);
            let _ = fs::remove_file(app.join(at));
            if !link(secret(&home), app.join(at)).unwrap() {
                return;
            }
            let why = read(&Folder::open(&app).unwrap()).err().unwrap();
            assert!(why.contains("it is a link"), "{at}: {why}");
            assert!(why.contains(at), "{at}: {why}");

            let packages = home.lay_out();

            assert_eq!(packages.keys().collect::<Vec<_>>(), ["sanctum.other"]);
            assert!(!home.packages().join(APP).exists());
        }
        for folder in ["dist", "pages", "migrations"] {
            let home = Home::new("folders");
            let app = home.build("example", APP, &[]);
            let elsewhere = home.0.join("outside/folder");
            fs::rename(app.join(folder), &elsewhere).unwrap();
            assert!(link(&elsewhere, app.join(folder)).unwrap());
            assert!(home.lay_out().is_empty(), "{folder}");
        }
        // The app's own folder.
        let home = Home::new("whole-link");
        let app = home.build("example", APP, &[]);
        fs::rename(&app, home.0.join("outside/app")).unwrap();
        assert!(link(home.0.join("outside/app"), app).unwrap());
        assert!(home.lay_out().is_empty());
    }

    #[test]
    fn a_manifest_names_nothing_outside_the_app() {
        let home = Home::new("names");
        let app = home.build("example", APP, &[]);
        let with = |change: serde_json::Value| {
            let mut manifest = json!({ "id": APP, "version": "1.0.0", "permissions": [] });
            for (name, value) in change.as_object().unwrap() {
                manifest[name] = value.clone();
            }
            fs::write(app.join(MANIFEST), manifest.to_string()).unwrap();
            home.lay_out().contains_key(APP)
        };
        assert!(with(json!({ "migrations": "migrations" })));
        assert!(with(
            json!({ "migrations": null, "version": "1.0.0-beta.1+5" })
        ));
        for change in [
            json!({ "migrations": "../outside" }),
            json!({ "migrations": "/outside" }),
            json!({ "migrations": "pages/../../outside" }),
            json!({ "migrations": "" }),
            json!({ "migrations": "nowhere" }),
            json!({ "version": "../1.0.0" }),
            json!({ "version": "1..0" }),
            json!({ "version": "1/0" }),
            json!({ "version": "" }),
            json!({ "version": "1".repeat(65) }),
            json!({ "id": "../sanctum.example" }),
            json!({ "id": "Sanctum.Example" }),
        ] {
            assert!(!with(change.clone()), "{change}");
        }
    }

    #[test]
    fn what_cannot_run_in_a_box_is_left_out() {
        let home = Home::new("left-out");
        let app = home.build("example", APP, &[]);
        fs::create_dir_all(home.0.join("built/empty")).unwrap();
        fs::write(home.0.join("built/README.md"), "").unwrap();
        home.build("twin", APP, &[]);
        fs::remove_file(app.join(BUNDLE)).unwrap();
        // The other of the same id has one.
        assert_eq!(home.lay_out().len(), 1);
        fs::remove_dir_all(home.0.join("built/twin")).unwrap();

        assert!(home.lay_out().is_empty());

        assert!(lay_out(&home.0.join("nowhere"), &home.packages()).is_err());
    }

    #[test]
    fn moods_and_what_connects_devices_come_first() {
        let home = Home::new("priority");
        home.build("moods", MOODS, &["places.read"]);
        home.build("driver", "sanctum.driver", &[CONNECTS_DEVICES]);
        home.build("weather", "sanctum.weather", &["places.location"]);

        let packages = home.lay_out();

        assert_eq!(packages[MOODS].priority, Priority::High);
        assert_eq!(packages["sanctum.driver"].priority, Priority::High);
        assert_eq!(packages["sanctum.weather"].priority, Priority::Background);
    }
}
