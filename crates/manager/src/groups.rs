//! The two programs apps run in, and what the manager says to one and hears
//! from it: a JSON object a line, both ways. That a line from the program is
//! 64 KB at most, its newline included, is part of the agreement: a longer one
//! is left out.
//!
//! What an app wrote comes through here, and is made harmless here, before
//! anything logs or prints it.

use std::io::Write;
use std::process::ChildStdin;
use std::sync::mpsc::{self, Sender};

use serde::{Deserialize, Serialize};

use crate::threads::vital;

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

impl Said {
    /// With nothing in it that could do harm in a log or a terminal. An id,
    /// which is the manager's own said back, stays as it is.
    pub fn harmless(self) -> Self {
        let id = |id: String| id.escape_default().to_string();
        match self {
            Self::Started { id: app } => Self::Started { id: id(app) },
            Self::Ended {
                id: app,
                code,
                reason,
            } => {
                let app = id(app);
                Self::Ended {
                    reason: harmless(&app, &reason),
                    id: app,
                    code,
                }
            }
            Self::Log { id: app, line } => {
                let app = id(app);
                Self::Log {
                    line: harmless(&app, &line),
                    id: app,
                }
            }
        }
    }
}

/// Whether a terminal or a log viewer may start a new line at `c`.
fn breaks(c: char) -> bool {
    matches!(
        c,
        '\n' | '\r' | '\u{b}' | '\u{c}' | '\u{85}' | '\u{2028}' | '\u{2029}'
    )
}

/// Whether `c` changes which way the writing around it runs.
fn turns(c: char) -> bool {
    matches!(
        c,
        '\u{61c}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'
    )
}

/// `text`, which the app `id` wrote: every line of it after the first starts
/// with the id, so that none passes for another's, and whatever else could
/// move the cursor or turn the writing around is spelled out.
fn harmless(id: &str, text: &str) -> String {
    let mut safe = String::with_capacity(text.len());
    let mut characters = text.trim_end_matches(breaks).chars().peekable();
    while let Some(c) = characters.next() {
        if c == '\r' && characters.peek() == Some(&'\n') {
            continue;
        }
        if breaks(c) {
            safe.push('\n');
            safe.push_str(id);
            safe.push_str(": ");
        } else if c != '\t' && (c.is_control() || turns(c)) {
            safe.extend(c.escape_unicode());
        } else {
            safe.push(c);
        }
    }
    safe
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
        vital("input", move || {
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
    fn a_line_an_app_forges_stays_its_own() {
        assert_eq!(
            harmless("one", "up\nsanctum.other: forged"),
            "up\none: sanctum.other: forged"
        );
        for (break_, text) in [
            "\r", "\r\n", "\u{b}", "\u{c}", "\u{85}", "\u{2028}", "\u{2029}",
        ]
        .map(|break_| (break_, format!("a{break_}b")))
        {
            assert_eq!(harmless("one", &text), "a\none: b", "{break_:?}");
        }
    }

    #[test]
    fn what_could_move_the_cursor_or_turn_the_writing_is_spelled_out() {
        assert_eq!(
            harmless("one", "\u{1b}[2Jgone\u{8}\0 \u{202e}txt\u{2066}"),
            r"\u{1b}[2Jgone\u{8}\u{0} \u{202e}txt\u{2066}"
        );
    }

    #[test]
    fn a_stack_stays_readable() {
        assert_eq!(
            harmless("one", "Error: no\n\tat a (a.js:1)\n    at b (b.js:2)\n"),
            "Error: no\none: \tat a (a.js:1)\none:     at b (b.js:2)"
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
