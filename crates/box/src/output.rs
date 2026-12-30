//! What goes to the manager. One thread writes it, so a manager that reads
//! slowly never holds up a box.

use std::io::{self, Write};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::thread::{self, JoinHandle};

use crate::Vital;
use crate::ending::Ending;
use crate::protocol::{Report, fitting};

/// Bytes of one box's log that wait to be written, 16 MB for all the boxes a
/// program may have. More lines are lost, and the log says how many.
const WAITING_BYTES: usize = 256 * 1024;

enum Waiting {
    Report(Report),
    Log(Arc<Log>, String),
    /// Lines were lost here. At most one of these waits per box.
    Lost(Arc<Log>),
}

#[derive(Clone)]
pub struct Output(Sender<Waiting>);

/// One box's share of the output.
pub struct BoxOutput {
    output: Output,
    log: Arc<Log>,
}

struct Log {
    id: String,
    /// Bytes that wait.
    waiting: AtomicUsize,
    /// Lines lost that the log doesn't tell of yet.
    lost: AtomicUsize,
}

impl Output {
    /// Starts the thread, which ends once every copy of the output is dropped
    /// and everything is written.
    pub fn start(mut to: impl Write + Send + 'static) -> io::Result<(Self, JoinHandle<()>)> {
        let (sender, waiting) = mpsc::channel();
        let thread = thread::Builder::new()
            .name("output".into())
            .spawn(move || {
                let _vital = Vital;
                for next in waiting {
                    // Nobody reads any more when this fails: the manager is
                    // gone, and the input is about to say so.
                    if let Ok(mut line) = serde_json::to_vec(&report(next)) {
                        line.push(b'\n');
                        let _ = to.write_all(&line).and_then(|()| to.flush());
                    }
                }
            })?;
        Ok((Self(sender), thread))
    }

    /// The output of a box that is about to start.
    pub fn of(&self, id: &str) -> BoxOutput {
        BoxOutput {
            output: self.clone(),
            log: Arc::new(Log {
                id: id.into(),
                waiting: AtomicUsize::new(0),
                lost: AtomicUsize::new(0),
            }),
        }
    }

    pub fn reaches(&self, id: &str, count: u64) {
        let id = id.into();
        self.send(Waiting::Report(Report::Reaches { id, count }));
    }

    pub fn ended(&self, id: &str, ending: Ending) {
        let Ending {
            code,
            reason,
            cause,
        } = ending;
        self.send(Waiting::Report(Report::Ended {
            id: id.into(),
            code,
            reason: fitting(reason),
            cause,
        }));
    }

    pub fn usage(&self, id: &str, (memory_bytes, processor_ms): (u64, u64)) {
        self.send(Waiting::Report(Report::Usage {
            id: id.into(),
            memory_bytes,
            processor_ms,
        }));
    }

    fn send(&self, next: Waiting) {
        let _ = self.0.send(next);
    }
}

impl BoxOutput {
    pub fn started(&self) {
        let id = self.log.id.clone();
        self.output.send(Waiting::Report(Report::Started { id }));
    }

    pub fn log(&self, line: String) {
        let line = fitting(line);
        let length = log_bytes(&line);
        if self.log.waiting.fetch_add(length, Ordering::Relaxed) + length <= WAITING_BYTES {
            self.output.send(Waiting::Log(Arc::clone(&self.log), line));
            return;
        }
        self.log.waiting.fetch_sub(length, Ordering::Relaxed);
        // The first one lost marks the place, and later ones count there until
        // it is written.
        if self.log.lost.fetch_add(1, Ordering::Relaxed) == 0 {
            self.output.send(Waiting::Lost(Arc::clone(&self.log)));
        }
    }
}

/// What to write, which no longer waits.
fn report(next: Waiting) -> Report {
    let (log, line) = match next {
        Waiting::Report(report) => return report,
        Waiting::Log(log, line) => {
            log.waiting.fetch_sub(log_bytes(&line), Ordering::Relaxed);
            (log, line)
        }
        Waiting::Lost(log) => {
            let lost = log.lost.swap(0, Ordering::Relaxed);
            let lines = if lost == 1 { "line" } else { "lines" };
            let line = format!("[{lost} log {lines} lost: they came faster than they were read]");
            (log, line)
        }
    };
    Report::Log {
        id: log.id.clone(),
        line,
    }
}

/// Counts the line and its place in the queue, so that empty lines count too.
fn log_bytes(line: &str) -> usize {
    size_of::<Waiting>() + line.len()
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    /// Takes a line, and then nothing until it is told to.
    struct Slow(mpsc::Receiver<()>, mpsc::Sender<Value>);

    impl Write for Slow {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            let _ = self.1.send(serde_json::from_slice(bytes).unwrap());
            let _ = self.0.recv();
            Ok(bytes.len())
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    /// What is written when nobody reads until `work` is done.
    fn written(work: impl FnOnce(&Output)) -> Vec<Value> {
        let (go, wait) = mpsc::channel();
        let (sender, lines) = mpsc::channel();
        let (output, writing) = Output::start(Slow(wait, sender)).unwrap();
        output.of("first").started();
        // The thread waits with this report while the queue fills.
        lines.recv().unwrap();
        work(&output);
        drop(output);
        drop(go);
        writing.join().unwrap();
        lines.iter().collect()
    }

    fn lines_of<'a>(written: &'a [Value], id: &str) -> Vec<&'a str> {
        let logs = written.iter().filter(|report| report["log"]["id"] == id);
        logs.map(|report| report["log"]["line"].as_str().unwrap())
            .collect()
    }

    #[test]
    fn a_box_loses_only_its_own_lines_and_its_log_says_how_many() {
        let long = "x".repeat(8 * 1024);
        let fits = WAITING_BYTES / log_bytes(&long);
        let written = written(|output| {
            let (steady, noisy) = (output.of("steady"), output.of("noisy"));
            for n in 0..1_000 {
                noisy.log(long.clone());
                steady.log(n.to_string());
            }
            output.ended("noisy", Ending::failed("Sorry"));
        });
        let steady: Vec<_> = (0..1_000).map(|n| n.to_string()).collect();
        assert_eq!(lines_of(&written, "steady"), steady);
        let noisy = lines_of(&written, "noisy");
        assert_eq!(noisy.len(), fits + 1);
        assert!(noisy.iter().take(fits).all(|line| *line == long));
        let lost = 1_000 - fits;
        let notice = format!("[{lost} log lines lost: they came faster than they were read]");
        assert_eq!(noisy.last(), Some(&notice.as_str()));
        // Its ending is never lost, and comes last.
        let ending = json!({
            "ended": { "id": "noisy", "code": 1, "reason": "Sorry", "cause": "app" }
        });
        assert_eq!(written.last(), Some(&ending));
    }

    #[test]
    fn empty_lines_count_too() {
        let fits = WAITING_BYTES / log_bytes("");
        let written = written(|output| {
            let noisy = output.of("noisy");
            for _ in 0..=fits {
                noisy.log(String::new());
            }
        });
        let noisy = lines_of(&written, "noisy");
        assert_eq!(noisy.len(), fits + 1);
        assert_eq!(
            noisy.last(),
            Some(&"[1 log line lost: they came faster than they were read]")
        );
    }

    #[test]
    fn every_line_arrives_or_is_counted_while_the_manager_reads() {
        const LINES: usize = 50_000;
        let (go, wait) = mpsc::channel::<()>();
        drop(go);
        let (sender, lines) = mpsc::channel();
        let (output, writing) = Output::start(Slow(wait, sender)).unwrap();
        let noisy = output.of("noisy");
        for _ in 0..LINES {
            noisy.log("x".repeat(100));
        }
        let log = Arc::clone(&noisy.log);
        drop((output, noisy));
        writing.join().unwrap();
        let written: Vec<_> = lines.iter().collect();
        let counted = lines_of(&written, "noisy").into_iter().map(|line| {
            let lost = line.strip_prefix('[').and_then(|line| line.split_once(' '));
            lost.map_or(1, |(lost, _)| lost.parse().unwrap())
        });
        assert_eq!(counted.sum::<usize>(), LINES);
        assert_eq!(log.waiting.load(Ordering::Relaxed), 0);
        assert_eq!(log.lost.load(Ordering::Relaxed), 0);
    }
}
