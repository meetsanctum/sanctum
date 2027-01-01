//! Reading folders someone else filled, without following a link in them. Each
//! file is opened once, from the folder that is open already, so nobody can put
//! something else in its place between a look at it and reading it.

use std::ffi::{OsStr, OsString};
use std::fs::{self, File};
use std::io;
use std::path::{Component, Path, PathBuf};

use crate::sys;

/// An open folder.
pub struct Folder {
    path: PathBuf,
    handle: File,
}

/// What a name in a folder stands for.
pub enum Opened {
    /// A folder in it.
    Folder(Folder),
    /// A file, open for reading.
    File(File),
}

impl Folder {
    /// Opens the folder at `path`, which may be a link itself.
    pub fn open(path: impl AsRef<Path>) -> io::Result<Self> {
        let path = fs::canonicalize(path)?;
        let handle = sys::no_links::open(&path)?;
        if !handle.metadata()?.is_dir() {
            return Err(io::ErrorKind::NotADirectory.into());
        }
        Ok(Self { path, handle })
    }

    /// The names in it, in order.
    pub fn names(&self) -> io::Result<Vec<OsString>> {
        // Only names: what they stand for is opened from this very folder,
        // whatever is at its path by now.
        let mut names = fs::read_dir(&self.path)?
            .map(|entry| Ok(entry?.file_name()))
            .collect::<io::Result<Vec<_>>>()?;
        names.sort();
        Ok(names)
    }

    /// Opens what has this name here. Fails for a link, for anything but a file
    /// or a folder, and for a name that leads elsewhere.
    pub fn get(&self, name: impl AsRef<OsStr>) -> io::Result<Opened> {
        let name = name.as_ref();
        let mut parts = Path::new(name).components();
        if parts.next() != Some(Component::Normal(name)) || parts.next().is_some() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "it isn't the name of a file",
            ));
        }
        let path = self.path.join(name);
        let handle = sys::no_links::open_in(&self.handle, name, &path)?;
        let about = handle.metadata()?;
        if about.is_dir() {
            Ok(Opened::Folder(Self { path, handle }))
        } else if about.is_file() {
            Ok(Opened::File(handle))
        } else {
            Err(io::Error::other("it is neither a file nor a folder"))
        }
    }
}

/// The failure for a link.
pub(crate) fn is_a_link() -> io::Error {
    io::Error::other("it is a link")
}

#[cfg(test)]
mod tests {
    use std::io::Read;

    use super::*;

    fn read(folder: &Folder, name: &str) -> io::Result<String> {
        let mut text = String::new();
        match folder.get(name)? {
            Opened::File(mut file) => file.read_to_string(&mut text)?,
            Opened::Folder(_) => panic!("{name} is a folder"),
        };
        Ok(text)
    }

    fn folder(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("no-links-{}-{name}", std::process::id()));
        fs::create_dir_all(path.join("package/inner")).unwrap();
        fs::write(path.join("secret"), "someone else's").unwrap();
        fs::write(path.join("package/file"), "its own").unwrap();
        fs::write(path.join("package/inner/file"), "its own too").unwrap();
        path
    }

    #[test]
    fn files_are_read_from_the_folder_and_no_name_leads_out_of_it() {
        let path = folder("names");
        let package = Folder::open(path.join("package")).unwrap();

        assert_eq!(package.names().unwrap(), ["file", "inner"]);
        assert_eq!(read(&package, "file").unwrap(), "its own");
        let Opened::Folder(inner) = package.get("inner").unwrap() else {
            panic!("inner isn't a folder");
        };
        assert_eq!(read(&inner, "file").unwrap(), "its own too");
        for name in ["", ".", "..", "../secret", "inner/file", "/etc/passwd"] {
            assert!(package.get(name).is_err(), "{name:?}");
        }
        assert_eq!(
            package.get("missing").err().unwrap().kind(),
            io::ErrorKind::NotFound
        );
        assert!(Folder::open(path.join("secret")).is_err());
        // Windows removes no folder that is open.
        drop((package, inner));
        fs::remove_dir_all(path).unwrap();
    }

    #[cfg(feature = "test-support")]
    #[test]
    fn a_link_is_not_followed_wherever_it_leads() {
        use crate::test_support::link;
        let path = folder("links");
        let package = path.join("package");
        let outside = path.join("secret");
        if !link(&outside, package.join("out")).unwrap() {
            return;
        }
        link(package.join("file"), package.join("in")).unwrap();
        link(package.join("inner"), package.join("to-folder")).unwrap();
        let package = Folder::open(&package).unwrap();

        for name in ["out", "in", "to-folder"] {
            let error = package.get(name).err().unwrap();
            assert_eq!(error.to_string(), "it is a link", "{name}");
        }
        drop(package);
        fs::remove_dir_all(path).unwrap();
    }
}
