//! What the manager keeps, in one folder that only the person running it can
//! read:
//!
//! ```text
//! apps/         a folder of data for each app, its database app.db in it
//! core/         the core's data: its database, the home's key, a file per app
//! logs/         what the core and the programs apps run in say
//! packages/     the apps that can run: a folder for each, one for its build in it
//! s/            where the core listens for apps
//! audit.json    what the manager did on its own, for Activity
//! host-ca.json  the host's certificate authority, its key with it
//! manager.json  what the manager remembers, such as the host's id
//! signing.json  when it last signed a certificate
//! manager.sock  where it answers the core
//! ```

use std::io;
use std::path::{Path, PathBuf};

use sanctum_platform::{data_folder, socket};

/// The longest app id the folder must leave room for in an app's socket path.
const APP_ID_ROOM: usize = 28;

/// The data folder and what's in it.
pub struct Folders {
    root: PathBuf,
}

impl Folders {
    /// Makes the folder at `root`, closed to others, with what the manager and
    /// the core need inside. Fails, saying so, if its path is too long for the
    /// sockets the system makes in it.
    pub fn create(root: &Path) -> io::Result<Self> {
        let folders = Self {
            root: std::path::absolute(root)?,
        };
        // The programs are told of files in it as text.
        if folders.root.to_str().is_none() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "the data folder's path isn't text",
            ));
        }
        folders.check_length(socket::longest_path())?;
        data_folder::create(&folders.root)?;
        for folder in [
            folders.apps(),
            folders.core(),
            folders.logs(),
            folders.packages(),
            folders.sockets(),
        ] {
            data_folder::create(folder)?;
        }
        Ok(folders)
    }

    fn check_length(&self, longest: Option<usize>) -> io::Result<()> {
        let Some(longest) = longest else {
            return Ok(());
        };
        let app = self
            .sockets()
            .join("a".repeat(APP_ID_ROOM))
            .join("core.sock");
        for path in [self.manager_socket(), app] {
            let length = path.as_os_str().len();
            if length > longest {
                let room = longest - (length - self.root.as_os_str().len());
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    format!(
                        "the data folder's path is too long for the sockets in it: \
                         {} is {} bytes and may be {room} at most",
                        self.root.display(),
                        self.root.as_os_str().len(),
                    ),
                ));
            }
        }
        Ok(())
    }

    /// The folder itself.
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Where each app's data is, in a folder named by its id.
    pub fn apps(&self) -> PathBuf {
        self.root.join("apps")
    }

    /// What the manager did on its own.
    pub fn audit(&self) -> PathBuf {
        self.root.join("audit.json")
    }

    /// The core's data folder.
    pub fn core(&self) -> PathBuf {
        self.root.join("core")
    }

    /// Where the core finds apps' packages.
    pub fn packages(&self) -> PathBuf {
        self.root.join("packages")
    }

    /// The logs.
    pub fn logs(&self) -> PathBuf {
        self.root.join("logs")
    }

    /// Where the core listens for apps.
    pub fn sockets(&self) -> PathBuf {
        self.root.join("s")
    }

    /// Where the manager answers the core.
    pub fn manager_socket(&self) -> PathBuf {
        self.root.join("manager.sock")
    }

    /// The manager's own small file.
    pub fn state_file(&self) -> PathBuf {
        self.root.join("manager.json")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folders(root: &str) -> Folders {
        Folders { root: root.into() }
    }

    #[test]
    fn a_folder_too_long_for_its_sockets_is_refused_with_its_room() {
        let usual = "/Users/seventeen-letters/Library/Application Support/Sanctum";
        folders(usual).check_length(Some(103)).unwrap();

        let long = format!("/{}", "a".repeat(80));
        let error = folders(&long).check_length(Some(103)).unwrap_err();

        assert!(
            error.to_string().contains("81 bytes and may be 62 at most"),
            "{error}"
        );
        folders(&long).check_length(None).unwrap();
    }
}
