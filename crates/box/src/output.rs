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

/// Bytes of log lines that wait to be written. More lines are lost.
const WAITING_BYTES: usize = 4 * 1024 * 1024;

#[derive(Clone)]
pub struct Output {
    reports: Sender<Report>,
    waiting: Arc<AtomicUsize>,
}

impl Output {
    /// Starts the thread, which ends once every copy of the output is dropped
    /// and everything is written.
    pub fn start(mut to: impl Write + Send + 'static) -> io::Result<(Self, JoinHandle<()>)> {
        let (reports, received) = mpsc::channel();
        let waiting = Arc::new(AtomicUsize::new(0));
        let written = Arc::clone(&waiting);
        let thread = thread::Builder::new()
            .name("output".into())
            .spawn(move || {
                let _vital = Vital;
                for report in received {
                    if let Report::Log { line, .. } = &report {
                        written.fetch_sub(line.len(), Ordering::Relaxed);
                    }
                    // Nobody reads any more when this fails: the manager is
                    // gone, and the input is about to say so.
                    if let Ok(mut line) = serde_json::to_vec(&report) {
                        line.push(b'\n');
                        let _ = to.write_all(&line).and_then(|()| to.flush());
                    }
                }
            })?;
        Ok((Self { reports, waiting }, thread))
    }

    pub fn started(&self, id: &str) {
        self.send(Report::Started { id: id.into() });
    }

    pub fn ended(&self, id: &str, Ending { code, reason }: Ending) {
        self.send(Report::Ended {
            id: id.into(),
            code,
            reason: fitting(reason),
        });
    }

    pub fn log(&self, id: &str, line: String) {
        let line = fitting(line);
        let length = line.len();
        if self.waiting.fetch_add(length, Ordering::Relaxed) + length > WAITING_BYTES {
            self.waiting.fetch_sub(length, Ordering::Relaxed);
            return;
        }
        self.send(Report::Log {
            id: id.into(),
            line,
        });
    }

    fn send(&self, report: Report) {
        let _ = self.reports.send(report);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Takes nothing until it is told to.
    struct Slow(mpsc::Receiver<()>, mpsc::Sender<usize>);

    impl Write for Slow {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            let _ = self.0.recv();
            let _ = self.1.send(bytes.len());
            Ok(bytes.len())
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn lines_nobody_reads_are_lost_past_a_limit_and_endings_never() {
        let (go, wait) = mpsc::channel();
        let (written, lengths) = mpsc::channel();
        let (output, writing) = Output::start(Slow(wait, written)).unwrap();
        for _ in 0..10_000 {
            output.log("a", "x".repeat(8 * 1024));
        }
        output.ended("a", Ending::failed("Sorry"));
        drop(output);
        drop(go);
        writing.join().unwrap();
        let lengths: Vec<_> = lengths.iter().collect();
        // One more than fits, as the first had been taken off already.
        assert!((512..=514).contains(&lengths.len()), "{}", lengths.len());
        assert!(lengths.last().unwrap() < &100);
    }
}
