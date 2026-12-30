//! The two programs apps run in, and what the manager says to one and hears
//! from it: a JSON object a line, both ways. That a line from the program is
//! 64 KB at most, its newline included, is part of the agreement: a longer one
//! is left out.
//!
//! What an app wrote comes through here, and is made harmless here, before
//! anything logs or prints it.

use std::io::Write;
use std::path::PathBuf;
use std::process::ChildStdin;
use std::sync::mpsc::{self, Sender};

use serde::{Deserialize, Serialize};

use crate::apps::Used;
use crate::logs::LINE_BYTES;
use crate::reach::Reach;
use crate::threads::vital;

/// The most of an id that is written. An app's own is far shorter.
const ID_CHARS: usize = 128;
/// The most one message's text may write, however much of it is spelled out
/// and however often the id is repeated before its lines.
const TEXT_BYTES: usize = LINE_BYTES as usize;

/// Which of the two programs.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Priority {
    /// For apps someone waits for.
    High,
    /// For apps that work on their own, which give way to everything else.
    #[default]
    Background,
}

/// An app to run.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct App {
    pub id: String,
    /// The folder of its package.
    pub package: PathBuf,
    /// Where it reaches the core.
    pub core: PathBuf,
    /// The most memory it may hold, in megabytes.
    pub memory_mb: u32,
    /// The file of its database, and the most megabytes of that.
    pub data: PathBuf,
    pub data_mb: u32,
    /// The devices it may reach; none without it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reach: Option<Reach>,
}

impl App {
    /// Whether this is the same build of the app with the same limits. What it
    /// may reach can change while it runs.
    pub fn is_as(&self, other: &Self) -> bool {
        self.package == other.package
            && self.memory_mb == other.memory_mb
            && self.data_mb == other.data_mb
    }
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
    /// Replaces what an app may reach.
    Reach {
        id: String,
        #[serde(flatten)]
        reach: Reach,
    },
    /// Asks what an app uses.
    Usage {
        id: String,
    },
}

/// What ended an app.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Cause {
    /// It ended itself, was stopped or failed.
    #[default]
    App,
    /// It went past its memory.
    Memory,
    /// The program it ran in, which failed or had no room for it.
    Program,
}

/// How an app ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ended {
    /// Its exit code, if it had one.
    pub code: Option<i32>,
    pub cause: Cause,
}

/// What a group's program says.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Said {
    /// What the app may reach is now what it was told with this count.
    Reaches {
        id: String,
        count: u64,
    },
    Started {
        id: String,
    },
    Ended {
        id: String,
        code: Option<i32>,
        #[serde(default)]
        reason: String,
        #[serde(default)]
        cause: Cause,
    },
    Log {
        id: String,
        line: String,
    },
    Usage {
        id: String,
        #[serde(flatten)]
        used: Used,
    },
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

/// `id`, as it is written. An app's own is short and plain, and stays as it
/// is; whatever stands in its place is cut and spelled out.
pub fn written(id: &str) -> String {
    let cut: String = id.chars().take(ID_CHARS).collect();
    cut.escape_default().to_string()
}

/// `text`, which the app `id` wrote: every line of it after the first starts
/// with the id, so that none passes for another's, whatever else could move the
/// cursor or turn the writing around is spelled out, and what would be too much
/// is cut.
pub fn harmless(id: &str, text: &str) -> String {
    let id = written(id);
    let mut safe = String::new();
    let mut characters = text.trim_end_matches(breaks).chars().peekable();
    while let Some(c) = characters.next() {
        if safe.len() >= TEXT_BYTES {
            safe.push_str(" (cut)");
            break;
        }
        if c == '\r' && characters.peek() == Some(&'\n') {
            continue;
        }
        if breaks(c) {
            safe.push('\n');
            safe.push_str(&id);
            safe.push_str(": ");
        } else if c != '\t' && (c.is_control() || turns(c)) {
            safe.extend(c.escape_unicode());
        } else {
            safe.push(c);
        }
    }
    safe
}

/// A line the app `id` wrote, as it goes into the log.
pub fn logged(id: &str, line: &str) -> String {
    format!("{}: {}", written(id), harmless(id, line))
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
        let app = App {
            id: "sanctum.example".into(),
            package: "/p".into(),
            core: "/c.sock".into(),
            memory_mb: 64,
            data: "/d/app.db".into(),
            data_mb: 256,
            reach: None,
        };
        let start = Command::Start(app.clone());
        let stop = Command::Stop {
            id: "sanctum.example".into(),
            within_ms: 500,
        };

        assert_eq!(
            serde_json::to_string(&start).unwrap(),
            concat!(
                r#"{"start":{"id":"sanctum.example","package":"/p","core":"/c.sock","#,
                r#""memoryMb":64,"data":"/d/app.db","dataMb":256}}"#
            )
        );
        let reaching = Command::Start(App {
            reach: Some(Reach::nothing()),
            ..app
        });
        let reaching = serde_json::to_string(&reaching).unwrap();
        assert!(
            reaching.ends_with(r#","reach":{"count":0,"addresses":[],"ports":[]}}}"#),
            "{reaching}"
        );
        let reach = Command::Reach {
            id: "sanctum.example".into(),
            reach: Reach::nothing(),
        };
        assert_eq!(
            serde_json::to_string(&reach).unwrap(),
            r#"{"reach":{"id":"sanctum.example","count":0,"addresses":[],"ports":[]}}"#
        );
        assert_eq!(
            serde_json::to_string(&stop).unwrap(),
            r#"{"stop":{"id":"sanctum.example","withinMs":500}}"#
        );
        let usage = Command::Usage {
            id: "sanctum.example".into(),
        };
        assert_eq!(
            serde_json::to_string(&usage).unwrap(),
            r#"{"usage":{"id":"sanctum.example"}}"#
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
    fn what_one_message_writes_has_a_bound() {
        // As much id and as many lines as one message holds, plain and not.
        for (id, text) in [
            ("i".repeat(32 * 1024), "\n".repeat(16 * 1024) + "end"),
            ("\u{10ffff}".repeat(8 * 1024), "a\u{2028}".repeat(8 * 1024)),
            ("one".into(), "\u{1}".repeat(64 * 1024)),
        ] {
            let line = logged(&id, &text);

            assert!(line.len() < TEXT_BYTES + 4096, "{}", line.len());
            assert!(line.ends_with(" (cut)"));
        }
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
        let said = |line: &str| serde_json::from_str::<Said>(line).unwrap();

        assert!(matches!(
            said(r#"{"started":{"id":"a"}}"#),
            Said::Started { .. }
        ));
        assert!(matches!(
            said(r#"{"ended":{"id":"a","code":null,"reason":"killed"}}"#),
            Said::Ended {
                code: None,
                cause: Cause::App,
                ..
            }
        ));
        for (written, cause) in [
            ("app", Cause::App),
            ("memory", Cause::Memory),
            ("program", Cause::Program),
        ] {
            let line = format!(r#"{{"ended":{{"id":"a","code":1,"cause":"{written}"}}}}"#);
            assert!(matches!(said(&line), Said::Ended { cause: said, .. } if said == cause));
        }
        assert!(matches!(
            said(r#"{"reaches":{"id":"a","count":7}}"#),
            Said::Reaches { count: 7, .. }
        ));
        assert!(matches!(
            said(r#"{"log":{"id":"a","line":"hi"}}"#),
            Said::Log { .. }
        ));
        let Said::Usage { id, used } =
            said(r#"{"usage":{"id":"a","memoryBytes":4096,"processorMs":12}}"#)
        else {
            panic!("not what an app uses");
        };
        assert_eq!(
            (id.as_str(), used.memory_bytes, used.processor_ms),
            ("a", 4096, 12)
        );
    }
}
