//! Log files of limited size: a full one becomes `<name>.log.1`, replacing
//! the one before it.

use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use crate::threads::vital;

/// How large a log grows before it is set aside.
const FILE_BYTES: u64 = 5 * 1024 * 1024;
/// A longer line is written in parts.
pub const LINE_BYTES: u64 = 64 * 1024;

struct Open {
    path: PathBuf,
    file: File,
    size: u64,
    limit: u64,
}

struct Shared {
    open: Mutex<Open>,
    /// How many threads still copy a program's output.
    following: Mutex<usize>,
    done: Condvar,
}

/// A log that several threads write to.
#[derive(Clone)]
pub struct Log(Arc<Shared>);

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// One of the threads copying into a log.
struct Following(Log);

impl Following {
    fn begin(log: &Log) -> Self {
        *lock(&log.0.following) += 1;
        Self(log.clone())
    }
}

impl Drop for Following {
    fn drop(&mut self) {
        *lock(&self.0.0.following) -= 1;
        self.0.0.done.notify_all();
    }
}

impl Log {
    pub fn open(path: PathBuf) -> io::Result<Self> {
        Self::limited(path, FILE_BYTES)
    }

    fn limited(path: PathBuf, limit: u64) -> io::Result<Self> {
        let file = append(&path)?;
        let size = file.metadata()?.len();
        let open = Mutex::new(Open {
            path,
            file,
            size,
            limit,
        });
        Ok(Self(Arc::new(Shared {
            open,
            following: Mutex::new(0),
            done: Condvar::new(),
        })))
    }

    /// Adds a line, which need not end with a newline. A line that can't be
    /// written is dropped: there is nobody to tell.
    pub fn line(&self, line: &[u8]) {
        let mut log = lock(&self.0.open);
        let line = line.strip_suffix(b"\n").unwrap_or(line);
        if log.size > 0 && log.size + line.len() as u64 >= log.limit {
            let mut older = log.path.clone().into_os_string();
            older.push(".1");
            if fs::rename(&log.path, older).is_ok()
                && let Ok(file) = append(&log.path)
            {
                log.file = file;
                log.size = 0;
            }
        }
        // In one write, so that a crash doesn't leave half a line.
        let whole = [line, b"\n"].concat();
        if log.file.write_all(&whole).is_ok() {
            log.size += whole.len() as u64;
        }
    }

    /// Copies what a program writes into the log, on a thread of its own, until
    /// the program and all it started have closed their end.
    pub fn follow(&self, output: impl Read + Send + 'static) {
        if let Err(error) = self.read(output, Self::line) {
            crate::say!("can't follow a program's output: {error}");
        }
    }

    /// As [`Log::follow`], with `each` to say what goes into the log.
    pub fn read(
        &self,
        output: impl Read + Send + 'static,
        mut each: impl FnMut(&Self, &[u8]) + Send + 'static,
    ) -> io::Result<()> {
        let following = Following::begin(self);
        vital("output", move || {
            for_each_line(output, |line| each(&following.0, line));
        })?;
        Ok(())
    }

    /// As [`Log::read`], for lines that mean something only whole: one too long
    /// is left out, and the log says so.
    pub fn read_whole(
        &self,
        output: impl Read + Send + 'static,
        mut each: impl FnMut(&Self, &[u8]) + Send + 'static,
    ) -> io::Result<()> {
        // In the middle of a line that came in parts.
        let mut cut = false;
        self.read(output, move |log, part| {
            let ends = part.ends_with(b"\n") || (part.len() as u64) < LINE_BYTES;
            if !cut && ends {
                each(log, part);
            } else if !cut {
                let kilobytes = LINE_BYTES / 1024;
                log.line(format!("a line over {kilobytes} KB was left out").as_bytes());
            }
            cut = !ends;
        })
    }

    /// Waits until `deadline` for what programs wrote before they ended to be
    /// in the log.
    pub fn drain(&self, deadline: Instant) {
        let left = deadline.saturating_duration_since(Instant::now());
        let following = lock(&self.0.following);
        let _ = self
            .0
            .done
            .wait_timeout_while(following, left, |following| *following > 0);
    }
}

fn append(path: &PathBuf) -> io::Result<File> {
    OpenOptions::new().append(true).create(true).open(path)
}

/// Calls `line` with each line read, and with each part of one that is too
/// long, until the end or a failure to read.
fn for_each_line(from: impl Read, mut line: impl FnMut(&[u8])) {
    let mut from = BufReader::new(from);
    let mut next = Vec::new();
    loop {
        next.clear();
        match from.by_ref().take(LINE_BYTES).read_until(b'\n', &mut next) {
            Ok(0) | Err(_) => return,
            Ok(_) => line(&next),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::thread;
    use std::time::Duration;

    use super::*;

    #[test]
    fn a_full_log_is_set_aside_and_only_one_is_kept() {
        let path = std::env::temp_dir().join(format!("sm-log-{}", std::process::id()));
        let older =
            path.with_file_name(format!("{}.1", path.file_name().unwrap().to_string_lossy()));
        let _ = fs::remove_file(&path);
        let log = Log::limited(path.clone(), 16).unwrap();

        for line in ["first one\n", "second one", "third one"] {
            log.line(line.as_bytes());
        }

        assert_eq!(fs::read_to_string(&path).unwrap(), "third one\n");
        assert_eq!(fs::read_to_string(&older).unwrap(), "second one\n");
        fs::remove_file(path).unwrap();
        fs::remove_file(older).unwrap();
    }

    #[test]
    fn draining_waits_for_output_still_being_read() {
        let path = std::env::temp_dir().join(format!("sm-drain-{}", std::process::id()));
        let _ = fs::remove_file(&path);
        let log = Log::open(path.clone()).unwrap();
        let (reader, mut writer) = io::pipe().unwrap();
        log.follow(reader);
        let writing = thread::spawn(move || {
            thread::sleep(Duration::from_millis(100));
            writeln!(writer, "last words").unwrap();
        });

        log.drain(Instant::now() + Duration::from_secs(10));

        assert_eq!(fs::read_to_string(&path).unwrap(), "last words\n");
        writing.join().unwrap();
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn a_line_to_be_read_whole_is_left_out_once_when_too_long() {
        let path = std::env::temp_dir().join(format!("sm-whole-{}", std::process::id()));
        let _ = fs::remove_file(&path);
        let log = Log::open(path.clone()).unwrap();
        let line = LINE_BYTES as usize;
        // The longest that fits, one too long by a byte, and one of many parts.
        let fits = "a".repeat(line - 1);
        let over = "b".repeat(line);
        let long = "c".repeat(line * 3 + 5);
        let written = format!("{fits}\n{over}\nbetween\n{long}\nlast");

        log.read_whole(io::Cursor::new(written.into_bytes()), Log::line)
            .unwrap();
        log.drain(Instant::now() + Duration::from_secs(10));

        let note = "a line over 64 KB was left out";
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            format!("{fits}\n{note}\nbetween\n{note}\nlast\n")
        );
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn a_line_too_long_comes_in_parts() {
        let long = vec![b'a'; LINE_BYTES as usize + 1];
        let mut lengths = Vec::new();

        for_each_line(&long[..], |line| lengths.push(line.len()));

        assert_eq!(lengths, [LINE_BYTES as usize, 1]);
    }
}
