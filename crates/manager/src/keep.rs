//! A program kept running: started again when it ends, after a wait that grows
//! while it keeps failing. It is never given up on.

use std::process::{ChildStderr, ChildStdin, ChildStdout};
use std::time::{Duration, Instant};

use sanctum_platform::program::{Ending, Program, Running};

use crate::say;

/// How long to wait before starting a program again.
struct Backoff {
    first: Duration,
    longest: Duration,
    /// A program that ran this long had not kept failing.
    settled: Duration,
    next: Duration,
}

impl Backoff {
    fn after(&mut self, ran: Duration) -> Duration {
        if ran >= self.settled {
            self.next = self.first;
        }
        let wait = self.next;
        self.next = (wait * 2).min(self.longest);
        wait
    }
}

/// The pipes of a program just started.
pub struct Pipes {
    /// Which start of the program this is, counting from one.
    pub serial: u64,
    pub stdin: Option<ChildStdin>,
    pub stdout: ChildStdout,
    pub stderr: ChildStderr,
}

pub struct Kept {
    /// What the program is, for what is said of it.
    pub name: &'static str,
    program: Program,
    backoff: Backoff,
    serial: u64,
    running: Option<(Running, Instant)>,
    /// When to start it again.
    due: Option<Instant>,
}

impl Kept {
    /// `program`, to start now.
    pub fn new(
        name: &'static str,
        program: Program,
        first: Duration,
        longest: Duration,
        settled: Duration,
    ) -> Self {
        Self {
            name,
            program,
            backoff: Backoff {
                first,
                longest,
                settled,
                next: first,
            },
            serial: 0,
            running: None,
            due: Some(Instant::now()),
        }
    }

    /// When it is next to be started, while it isn't running.
    pub fn due(&self) -> Option<Instant> {
        self.due
    }

    /// Whether `serial` is of the program now running.
    pub fn is_current(&self, serial: u64) -> bool {
        self.running.is_some() && serial == self.serial
    }

    /// Starts it if it is due. `ended` is called with the start's number once
    /// it has ended.
    pub fn start_if_due(
        &mut self,
        ended: impl FnOnce(u64, Ending) + Send + 'static,
    ) -> Option<Pipes> {
        if self.due.is_none_or(|due| due > Instant::now()) {
            return None;
        }
        self.due = None;
        self.serial += 1;
        let serial = self.serial;
        match self
            .program
            .start_watched(move |ending| ended(serial, ending))
        {
            Ok(started) => {
                say!("{} started", self.name);
                self.running = Some((started.running, Instant::now()));
                Some(Pipes {
                    serial,
                    stdin: started.stdin,
                    stdout: started.stdout,
                    stderr: started.stderr,
                })
            }
            Err(error) => {
                let wait = self.backoff.after(Duration::ZERO);
                say!("{} couldn't start ({error}); {}", self.name, again(wait));
                self.due = Some(Instant::now() + wait);
                None
            }
        }
    }

    /// Takes in that the start numbered `serial` has ended. True if it was the
    /// one running, which is then due again.
    pub fn ended(&mut self, serial: u64, ending: Ending) -> bool {
        if !self.is_current(serial) {
            return false;
        }
        let Some((_, since)) = self.running.take() else {
            return false;
        };
        let wait = self.backoff.after(since.elapsed());
        say!("{} ended ({}); {}", self.name, how(ending), again(wait));
        self.due = Some(Instant::now() + wait);
        true
    }

    /// Ends the program running, which is then started again like any that
    /// ended.
    pub fn end(&self) {
        if let Some((running, _)) = &self.running {
            running.end();
        }
    }

    /// Ends it for good: waits until `deadline` for it to end as it was asked
    /// to, then ends it by force.
    pub fn finish(&mut self, deadline: Instant) {
        self.due = None;
        let Some((running, _)) = self.running.take() else {
            return;
        };
        let left = deadline.saturating_duration_since(Instant::now());
        if running.wait_timeout(left).is_none() {
            say!("{} didn't end when asked; ending it", self.name);
            running.end();
            running.wait();
        }
    }
}

fn again(wait: Duration) -> String {
    format!("starting it again in {:.1} s", wait.as_secs_f32())
}

/// How a program ended, in words.
pub fn how(ending: Ending) -> String {
    match ending {
        Ending::Code(code) => format!("exit code {code}"),
        Ending::Signal(signal) => format!("signal {signal}"),
        Ending::Unknown => "no reason given".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_double_to_the_longest_and_start_over_after_a_long_run() {
        let second = Duration::from_secs(1);
        let mut backoff = Backoff {
            first: second,
            longest: second * 5,
            settled: second * 60,
            next: second,
        };

        let waits: Vec<_> = (0..5).map(|_| backoff.after(second).as_secs()).collect();

        assert_eq!(waits, [1, 2, 4, 5, 5]);
        assert_eq!(backoff.after(second * 60), second);
        assert_eq!(backoff.after(second), second * 2);
    }
}
