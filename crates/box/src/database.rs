//! The app's database file, on the program's side of the wall. SQLite runs in
//! the box; this gives it the one file it may have, with the log beside it, and
//! counts what they take. It asks for a file by number, never by name.

use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{self, ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::PathBuf;
use std::time::Instant;

use sanctum_platform::{data_folder, database_lock};
use sha2::{Digest, Sha256};
use wasmtime::{Caller, Linker, Result};

use crate::calls::{BOX, Host, parts, read, room};
#[cfg(test)]
use crate::crashes::Step;
use crate::ending::Ending;
#[cfg(test)]
use crate::faults::Use;
use crate::limits;
use crate::package;

const DATA: usize = 0;
const LOG: usize = 1;
/// What is added to the database's name for each file, as SQLite names them.
const NAMES: [&str; 3] = ["", "-wal", "-journal"];

// What became of a change to a file.
const DONE: i32 = 0;
const OVER_LIMIT: i32 = 1;
const DISK_FULL: i32 = 2;
const FAILED: i32 = 3;

/// The files of one box's database.
#[derive(Default)]
pub struct Database {
    /// Its path, and the bytes the database may take without its log.
    place: Option<(PathBuf, u64)>,
    files: [Option<Open>; 3],
    /// The most bytes each file may have, fixed before the box writes any.
    most: Option<[u64; 3]>,
    /// A sync failed. The system may forget what it couldn't write and call the
    /// next one done, so this box changes nothing any more.
    has_failed: bool,
    /// It has had the time to load once.
    has_opened: bool,
}

struct Open {
    file: File,
    size: u64,
    /// Its folder doesn't know of it for certain until that is synced too.
    is_new: bool,
}

impl Database {
    pub fn new(place: Option<(PathBuf, u64)>) -> Self {
        Self {
            place,
            ..Self::default()
        }
    }

    /// Tells a test what became of a file.
    #[cfg(test)]
    fn keep(&self, step: Step) {
        crate::crashes::add(self.place.as_ref().map(|(path, _)| path.as_path()), step);
    }

    /// Fails where a test wants this use to.
    #[cfg(test)]
    fn may_fail(&self, what: Use) -> io::Result<()> {
        crate::faults::at(self.place.as_ref().map(|(path, _)| path.as_path()), what)
    }

    fn may_change(&self) -> io::Result<()> {
        if self.has_failed {
            return Err(io::Error::other("a sync failed before"));
        }
        Ok(())
    }

    fn path(&self, file: usize) -> io::Result<PathBuf> {
        let (data, _) = self.place.as_ref().ok_or(ErrorKind::NotFound)?;
        let mut path = data.clone().into_os_string();
        path.push(NAMES.get(file).ok_or(ErrorKind::NotFound)?);
        Ok(path.into())
    }

    /// Takes the database for this box alone. Answers how many KB it may have.
    fn take(&mut self) -> Result<i32, String> {
        let Some((path, limit)) = &self.place else {
            return Err("This box has no database".into());
        };
        let limit = *limit;
        let failed = |error: io::Error| format!("The database's file: {error}");
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder).map_err(failed)?;
        }
        self.open(DATA, true).map_err(failed)?;
        let Some(data) = &mut self.files[DATA] else {
            return Err(failed(ErrorKind::NotFound.into()));
        };
        database_lock::lock(&data.file).map_err(|error| match error {
            TryLockError::WouldBlock => "The database is in use already".into(),
            TryLockError::Error(error) => failed(error),
        })?;
        // Only now: until then another program may have been at work on it.
        data.size = data.file.metadata().map_err(failed)?.len();
        if self.most.is_none() {
            let had = data.size;
            let waits = self.size(LOG as u32).unwrap_or(0);
            let journal = self.size(2).unwrap_or(0);
            // What was there before this box wrote anything fits, also under
            // a lower limit. The log takes one transaction over every page.
            // Reopening never turns the box's own writes into more allowance.
            let pages = limit.max(had).div_ceil(limits::PAGE);
            let log = pages
                .saturating_mul(limits::PAGE + limits::PAGE_HEAD)
                .saturating_add(limits::LOG_WAITS);
            self.most = Some([
                limit.max(had.saturating_add(waits)),
                log.max(waits),
                limit.max(journal),
            ]);
        }
        Ok((limit / 1024) as i32)
    }

    fn open(&mut self, file: usize, create: bool) -> io::Result<()> {
        let path = self.path(file)?;
        let mut options = OpenOptions::new();
        options.read(true).write(true);
        let (opened, is_new) = match options.open(&path) {
            Err(error) if create && error.kind() == ErrorKind::NotFound => {
                (options.create_new(true).open(&path)?, true)
            }
            opened => (opened?, false),
        };
        let size = opened.metadata()?.len();
        #[cfg(test)]
        if is_new {
            self.keep(Step::Created(file));
        }
        self.files[file] = Some(Open {
            file: opened,
            size,
            is_new,
        });
        Ok(())
    }

    fn get(&mut self, file: u32) -> io::Result<&mut Open> {
        let open = self.files.get_mut(file as usize).and_then(Option::as_mut);
        open.ok_or_else(|| ErrorKind::NotFound.into())
    }

    /// Its size, also when it isn't open.
    fn size(&mut self, file: u32) -> io::Result<u64> {
        match self.get(file) {
            Ok(open) => Ok(open.size),
            Err(_) => Ok(fs::metadata(self.path(file as usize)?)?.len()),
        }
    }

    /// How many bytes there were, up to the end of the file.
    fn read(&mut self, file: u32, to: &mut [u8], at: u64) -> io::Result<usize> {
        #[cfg(test)]
        self.may_fail(Use::Read)?;
        let open = self.get(file)?;
        open.file.seek(SeekFrom::Start(at))?;
        let mut read = 0;
        while read < to.len() {
            let left = &mut to[read..];
            // The system may answer with less than was asked for.
            #[cfg(test)]
            let left = crate::faults::less(left);
            match open.file.read(left) {
                Ok(0) => break,
                Ok(more) => read += more,
                Err(error) if error.kind() == ErrorKind::Interrupted => {}
                Err(error) => return Err(error),
            }
        }
        Ok(read)
    }

    fn write(&mut self, file: u32, bytes: &[u8], at: u64) -> io::Result<()> {
        self.may_change()?;
        let end = at.saturating_add(bytes.len() as u64);
        let most = self
            .most
            .and_then(|most| most.get(file as usize).copied())
            .unwrap_or(0);
        self.get(file)?;
        if end > most {
            return Err(ErrorKind::QuotaExceeded.into());
        }
        #[cfg(test)]
        if let Err(error) = self.may_fail(Use::Write) {
            // As a full disk does, which takes a part.
            let open = self.get(file)?;
            open.file.seek(SeekFrom::Start(at))?;
            open.file.write_all(&bytes[..bytes.len() / 3])?;
            open.size = open.file.metadata()?.len();
            return Err(error);
        }
        let open = self.get(file)?;
        open.file.seek(SeekFrom::Start(at))?;
        if let Err(error) = open.file.write_all(bytes) {
            // A part may have been written.
            open.size = open.file.metadata().map_or(open.size, |now| now.len());
            return Err(error);
        }
        open.size = open.size.max(end);
        #[cfg(test)]
        self.keep(Step::Wrote(file as usize, at, bytes.to_vec()));
        Ok(())
    }

    fn truncate(&mut self, file: u32, size: u64) -> io::Result<()> {
        self.may_change()?;
        #[cfg(test)]
        self.may_fail(Use::Cut)?;
        let open = self.get(file)?;
        // Never a way to make it longer.
        if size < open.size {
            open.file.set_len(size)?;
            open.size = size;
            #[cfg(test)]
            self.keep(Step::Cut(file as usize, size));
        }
        Ok(())
    }

    /// Returns once what was written is on the disk.
    fn sync(&mut self, file: u32) -> io::Result<()> {
        self.may_change()?;
        #[cfg(test)]
        let fault = self.may_fail(Use::Sync);
        #[cfg(not(test))]
        let fault = Ok(());
        let open = self.get(file)?;
        if let Err(error) = fault.and_then(|()| open.file.sync_all()) {
            self.has_failed = true;
            return Err(error);
        }
        let is_new = open.is_new;
        #[cfg(test)]
        self.keep(Step::Synced(file as usize));
        if is_new {
            self.sync_folder()?;
            self.get(file)?.is_new = false;
        }
        Ok(())
    }

    fn delete(&mut self, file: u32) -> io::Result<()> {
        let file = file as usize;
        if file == DATA {
            return Err(ErrorKind::PermissionDenied.into());
        }
        self.may_change()?;
        #[cfg(test)]
        self.may_fail(Use::Delete)?;
        fs::remove_file(self.path(file)?)?;
        #[cfg(test)]
        self.keep(Step::Deleted(file));
        self.sync_folder()
    }

    /// Puts a file's coming or going on the disk. Where the system or the file
    /// system can't sync a folder, that counts as done, so that apps can still
    /// write there. Any other error ends all writing, as a file's does.
    fn sync_folder(&mut self) -> io::Result<()> {
        #[cfg(test)]
        let fault = self.may_fail(Use::SyncFolder);
        #[cfg(not(test))]
        let fault = Ok(());
        let synced = fault.and_then(|()| {
            let folder = self
                .place
                .as_ref()
                .and_then(|(path, _)| path.parent())
                .ok_or(ErrorKind::NotFound)?;
            data_folder::sync(folder)
        });
        if let Err(error) = synced {
            self.has_failed = true;
            return Err(error);
        }
        #[cfg(test)]
        self.keep(Step::SyncedFolder);
        Ok(())
    }
}

/// Every step's outcome as the engine's shim counts them.
fn outcome(done: io::Result<()>) -> i32 {
    match done.map_err(|error| error.kind()) {
        Ok(()) => DONE,
        Err(ErrorKind::QuotaExceeded) => OVER_LIMIT,
        Err(ErrorKind::StorageFull) => DISK_FULL,
        Err(_) => FAILED,
    }
}

/// Leaves a text for the engine to take. Its length, or as a negative that of
/// what went wrong.
fn answer(host: &mut Host, text: Result<Vec<u8>, String>) -> i32 {
    let (text, sign) = match text {
        Ok(text) => (text, 1),
        Err(reason) => (reason.into_bytes(), -1),
    };
    host.answer = text;
    sign * host.answer.len() as i32
}

/// The migrations in a folder of the package, as Drizzle Kit writes them: a
/// journal that names them in order, and a file of statements for each.
fn migrations(host: &Host, folder: &str) -> Result<Vec<u8>, Ending> {
    #[derive(serde::Deserialize)]
    struct Journal {
        entries: Vec<Entry>,
    }
    #[derive(serde::Deserialize)]
    struct Entry {
        when: u64,
        tag: String,
    }
    host.check_time()?;
    let read =
        |name: &str, limit| package::read(&host.app.package, &format!("{folder}/{name}"), limit);
    let journal = read("meta/_journal.json", limits::MIGRATIONS_BYTES)?;
    let journal: Journal = serde_json::from_slice(&journal)
        .map_err(|error| Ending::failed(format!("Its {folder}/meta/_journal.json: {error}")))?;
    let mut all = Vec::new();
    for Entry { when, tag } in journal.entries {
        host.check_time()?;
        let left = limits::MIGRATIONS_BYTES.saturating_sub(all.len() as u64);
        let sql = String::from_utf8(read(&format!("{tag}.sql"), left)?)
            .ok()
            .filter(|sql| !sql.contains('\0'))
            .ok_or_else(|| Ending::failed(format!("Its {folder}/{tag}.sql isn't text")))?;
        let hash: String = Sha256::digest(&sql)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let statements: Vec<_> = sql.split("--> statement-breakpoint").collect();
        let head = format!("{when}\0{hash}\0{}\0", statements.len());
        all.extend_from_slice(head.as_bytes());
        for statement in statements {
            all.extend_from_slice(statement.as_bytes());
            all.push(0);
        }
    }
    Ok(all)
}

/// Uses the files, for which a turn has time of its own.
fn on_disk<T>(host: &mut Host, work: impl FnOnce(&mut Database) -> T) -> T {
    let since = Instant::now();
    let done = work(&mut host.database);
    host.waited(since.elapsed());
    done
}

/// What the engine's SQLite calls.
pub fn link(linker: &mut Linker<Host>) -> Result<()> {
    type Call<'a> = Caller<'a, Host>;
    linker.func_wrap(BOX, "open_data", |mut call: Call| {
        let host = call.data_mut();
        if !std::mem::replace(&mut host.database.has_opened, true) {
            host.start_opening();
        }
        match host.database.take() {
            Ok(kilobytes) => kilobytes,
            Err(reason) => answer(host, Err(reason)),
        }
    })?;
    linker.func_wrap(BOX, "opened_data", |mut call: Call| {
        call.data_mut().end_opening();
    })?;
    linker.func_wrap(BOX, "close_data", |mut call: Call| {
        call.data_mut().database.files = Default::default();
    })?;
    linker.func_wrap(BOX, "migrations", |mut call: Call, at: u32, length: u32| {
        let (memory, host) = parts(&mut call)?;
        // It becomes a part of what is said about each file in it.
        let found = if length > limits::FOLDER_BYTES {
            Err("The name of its migrations' folder is over 1 KB".into())
        } else {
            let folder = String::from_utf8_lossy(read(memory, at, length)?);
            migrations(host, &folder).map_err(|ending| ending.reason)
        };
        // Package errors are returned to JavaScript; a deadline or stop ends
        // the box even when the app catches errors from opening its database.
        host.check_time()?;
        Ok(answer(host, found))
    })?;
    linker.func_wrap(
        BOX,
        "file_open",
        |mut call: Call, file: u32, create: i32| {
            let database = &mut call.data_mut().database;
            let file = file as usize;
            // The database itself is open from the start, for the one
            // connection there is.
            let opened = match database.files.get(file) {
                Some(Some(_)) if file == DATA => Ok(()),
                Some(None) => database.open(file, create != 0),
                _ => Err(ErrorKind::ResourceBusy.into()),
            };
            i32::from(opened.is_ok())
        },
    )?;
    linker.func_wrap(BOX, "file_close", |mut call: Call, file: u32| {
        let files = &mut call.data_mut().database.files;
        // The database keeps its lock until the box lets go of it.
        if let Some(open) = files
            .get_mut(file as usize)
            .filter(|_| file as usize != DATA)
        {
            *open = None;
        }
    })?;
    linker.func_wrap(BOX, "file_size", |mut call: Call, file: u32| {
        let size = call.data_mut().database.size(file);
        size.map_or(-1, |size| size as i64)
    })?;
    linker.func_wrap(
        BOX,
        "file_read",
        |mut call: Call, file: u32, to: u32, length: u32, at: i64| {
            let (memory, host) = parts(&mut call)?;
            let to = room(memory, to, length)?;
            let read = on_disk(host, |files| files.read(file, to, at as u64));
            Ok(read.map_or(-1, |read| read as i32))
        },
    )?;
    linker.func_wrap(
        BOX,
        "file_write",
        |mut call: Call, file: u32, from: u32, length: u32, at: i64| {
            let (memory, host) = parts(&mut call)?;
            let bytes = read(memory, from, length)?;
            Ok(outcome(on_disk(host, |files| {
                files.write(file, bytes, at as u64)
            })))
        },
    )?;
    linker.func_wrap(
        BOX,
        "file_truncate",
        |mut call: Call, file: u32, size: i64| {
            outcome(on_disk(call.data_mut(), |files| {
                files.truncate(file, size as u64)
            }))
        },
    )?;
    linker.func_wrap(BOX, "file_sync", |mut call: Call, file: u32| {
        outcome(on_disk(call.data_mut(), |files| files.sync(file)))
    })?;
    linker.func_wrap(BOX, "file_delete", |mut call: Call, file: u32| {
        outcome(on_disk(call.data_mut(), |files| files.delete(file)))
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::time::Duration;

    use crate::connection::Connections;
    use crate::devices::Devices;
    use crate::inbox::Inbox;
    use crate::output::Output;
    use crate::protocol::Start;

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("box-{name}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn reopening_never_increases_the_files_allowances() {
        let folder = folder("quota");
        let mut database = Database::new(Some((folder.join("app.db"), 32 * 1024 * 1024)));
        database.take().unwrap();
        let most = database.most.unwrap();
        for _ in 0..4 {
            database.open(LOG, true).unwrap();
            database.open(2, true).unwrap();
            for (file, most) in most.into_iter().enumerate() {
                database.write(file as u32, &[1], most - 1).unwrap();
            }
            database.files = Default::default();
            database.take().unwrap();
            database.open(LOG, false).unwrap();
            database.open(2, false).unwrap();
            for (file, most) in most.into_iter().enumerate() {
                assert_eq!(
                    database.write(file as u32, &[1], most).unwrap_err().kind(),
                    ErrorKind::QuotaExceeded
                );
            }
            database.files[LOG] = None;
            database.files[2] = None;
        }
        drop(database);
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn oversized_files_can_recover_without_granting_more_growth() {
        let folder = folder("recovery-quota");
        for (suffix, size) in NAMES.into_iter().zip([48, 56, 40]) {
            let file = File::create(folder.join(format!("app.db{suffix}"))).unwrap();
            file.set_len(size * 1024 * 1024).unwrap();
        }
        let mut database = Database::new(Some((folder.join("app.db"), 32 * 1024 * 1024)));
        database.take().unwrap();
        database.open(LOG, false).unwrap();
        database.open(2, false).unwrap();
        let most = database.most.unwrap();
        assert_eq!(most[DATA], 104 * 1024 * 1024);
        // Recovery may copy the waiting log into the database, and keep or
        // shorten every file that was over its limit when this box began.
        for (file, most) in most.into_iter().enumerate() {
            database.write(file as u32, &[1], most - 1).unwrap();
            database.truncate(file as u32, 4096).unwrap();
        }
        database.files = Default::default();
        database.take().unwrap();
        assert_eq!(database.most, Some(most));
        assert_eq!(
            database
                .write(DATA as u32, &[1], most[DATA])
                .unwrap_err()
                .kind(),
            ErrorKind::QuotaExceeded
        );
        drop(database);
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn migration_files_stop_loading_when_the_deadline_expires() {
        let folder = folder("migration-time");
        fs::create_dir_all(folder.join("migrations/meta")).unwrap();
        let entry = serde_json::json!({ "when": 1, "tag": "empty" });
        let journal = serde_json::json!({ "entries": vec![entry; 100_000] });
        fs::write(
            folder.join("migrations/meta/_journal.json"),
            journal.to_string(),
        )
        .unwrap();
        fs::write(folder.join("migrations/empty.sql"), "").unwrap();
        let (output, writing) = Output::start(io::sink()).unwrap();
        let inbox = Arc::new(Inbox::default());
        let mut host = Host::new(
            Start {
                id: "sanctum.example".into(),
                package: folder.clone(),
                core: "unused".into(),
                memory_mb: 64,
                reach: None,
                data: None,
                data_mb: None,
            },
            Vec::new(),
            output.of("sanctum.example"),
            Arc::clone(&inbox),
            Arc::new(Connections::default()),
            Arc::new(Devices::new(|_| false, inbox, None)),
        );
        host.deadline = Some((Instant::now() + Duration::from_millis(1), limits::TURN));
        assert_eq!(
            migrations(&host, "migrations"),
            Err(Ending::time(limits::TURN))
        );
        drop((host, output));
        writing.join().unwrap();
        fs::remove_dir_all(folder).unwrap();
    }
}
