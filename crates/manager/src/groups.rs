//! The two programs apps run in, and what the manager says to one and hears
//! from it: a JSON object a line, both ways.

use std::io::Write;
use std::process::ChildStdin;
use std::sync::mpsc::{self, Sender};
use std::thread;

use serde::{Deserialize, Serialize};

/// Which of the two programs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Priority {
    /// For apps someone waits for.
    High,
    /// For apps that work on their own, which give way to everything else.
    Background,
}

/// An app to run.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct App {
    /// The app's id.
    pub id: String,
    /// The folder of its package.
    pub package: String,
    /// Where it reaches the core.
    pub core: String,
    /// The most memory it may hold, in megabytes.
    pub memory_mb: u32,
}

/// What a group's program is told.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Command {
    Start(App),
    #[serde(rename_all = "camelCase")]
    Stop {
        id: String,
        within_ms: u64,
    },
}

/// What a group's program says.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Said {
    Started {
        id: String,
    },
    Ended {
        id: String,
        code: Option<i32>,
        #[serde(default)]
        reason: String,
    },
    Log {
        id: String,
        line: String,
    },
}

/// What happened to an app.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AppEvent {
    /// Its group's program says it started.
    Started {
        /// The app's id.
        id: String,
    },
    /// It ended, or could not be started.
    Ended {
        /// The app's id.
        id: String,
        /// Its exit code, if it had one.
        code: Option<i32>,
        /// Why, in words.
        reason: String,
    },
}

/// The lines to a running program. They go through a thread of their own, so
/// that a program that stops reading holds nothing else up. Dropping this
/// closes the program's input once what was sent is written.
pub struct Input(Sender<String>);

impl Input {
    pub fn new(mut stdin: ChildStdin) -> std::io::Result<Self> {
        let (sender, lines) = mpsc::channel::<String>();
        thread::Builder::new().name("input".into()).spawn(move || {
            for line in lines {
                // It has ended, which is heard of separately.
                if stdin.write_all(line.as_bytes()).is_err() {
                    break;
                }
            }
        })?;
        Ok(Self(sender))
    }

    pub fn send(&self, command: &Command) {
        let mut line = serde_json::to_string(command).expect("commands are plain data");
        line.push('\n');
        let _ = self.0.send(line);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commands_are_said_as_agreed() {
        let start = Command::Start(App {
            id: "sanctum.example".into(),
            package: "/p".into(),
            core: "/c.sock".into(),
            memory_mb: 64,
        });
        let stop = Command::Stop {
            id: "sanctum.example".into(),
            within_ms: 500,
        };

        assert_eq!(
            serde_json::to_string(&start).unwrap(),
            r#"{"start":{"id":"sanctum.example","package":"/p","core":"/c.sock","memoryMb":64}}"#
        );
        assert_eq!(
            serde_json::to_string(&stop).unwrap(),
            r#"{"stop":{"id":"sanctum.example","withinMs":500}}"#
        );
    }

    #[test]
    fn what_a_program_says_is_understood() {
        let said = |line| serde_json::from_str::<Said>(line).unwrap();

        assert!(matches!(
            said(r#"{"started":{"id":"a"}}"#),
            Said::Started { .. }
        ));
        assert!(matches!(
            said(r#"{"ended":{"id":"a","code":null,"reason":"killed"}}"#),
            Said::Ended { code: None, .. }
        ));
        assert!(matches!(
            said(r#"{"log":{"id":"a","line":"hi"}}"#),
            Said::Log { .. }
        ));
    }
}
