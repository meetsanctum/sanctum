//! What the manager and this program say to each other: one JSON object per
//! line, orders on standard input and reports on standard output. No line is
//! longer than 64 KB as it is written, its end included: an order that is gets
//! refused, and a report's text is cut to fit.

use std::io::{self, BufRead, Read};
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::reach::Reach;

/// Bytes of an order.
const ORDER_BYTES: usize = 64 * 1024;
/// Bytes of a report, with the end of its line.
pub const REPORT_BYTES: usize = 64 * 1024;
/// What a report takes besides its text: names, a code, and an id of 128 bytes
/// that JSON writes as six each.
const AROUND_TEXT: usize = 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Order {
    Start(Start),
    Stop(Stop),
    Reach(ReachOf),
}

/// Starts an app in a box of its own.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Start {
    pub id: String,
    /// The folder of its package.
    pub package: PathBuf,
    /// The path of the core's socket for this app.
    pub core: PathBuf,
    /// The memory in its manifest.
    pub memory_mb: u32,
    /// The devices it may reach. None without it.
    pub reach: Option<Reach>,
}

/// Replaces what a running app may reach.
#[derive(Debug, Deserialize)]
pub struct ReachOf {
    pub id: String,
    #[serde(flatten)]
    pub reach: Reach,
}

/// Stops an app, whose stop hook gets `within_ms`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stop {
    pub id: String,
    pub within_ms: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Report {
    /// What it may reach is now what the order with this count said, and every
    /// connection to anything else is gone. For a start, before its bundle runs.
    /// A read already handed to a turn as the order came can still reach the app
    /// just after this.
    Reaches {
        id: String,
        count: u64,
    },
    /// Its bundle has run, and listens.
    Started {
        id: String,
    },
    /// It is over, its memory free and its connections closed.
    Ended {
        id: String,
        code: i32,
        reason: String,
    },
    Log {
        id: String,
        line: String,
    },
}

/// A report's text, cut where the report would become too long. What counts is
/// how JSON writes it: a control character of one byte takes up to six.
pub fn fitting(mut text: String) -> String {
    const CUT: &str = "…";
    let room = REPORT_BYTES - AROUND_TEXT;
    let mut written = 0;
    // Where to cut, should it turn out too long.
    let mut kept = 0;
    for (at, character) in text.char_indices() {
        written += match character {
            '"' | '\\' | '\u{8}' | '\t' | '\n' | '\u{c}' | '\r' => 2,
            '\0'..='\u{1f}' => 6,
            _ => character.len_utf8(),
        };
        if written > room {
            text.truncate(kept);
            text.push_str(CUT);
            return text;
        }
        if written <= room - CUT.len() {
            kept = at + character.len_utf8();
        }
    }
    text
}

/// The next order, or why its line isn't one. None once the input has closed.
pub fn next_order(input: &mut impl BufRead) -> io::Result<Option<Result<Order, String>>> {
    let mut line = Vec::new();
    let read = (&mut *input)
        .take(ORDER_BYTES as u64 + 1)
        .read_until(b'\n', &mut line)?;
    if read == 0 {
        return Ok(None);
    }
    if line.last() != Some(&b'\n') && line.len() > ORDER_BYTES {
        input.skip_until(b'\n')?;
        return Ok(Some(Err(format!("a line of over {ORDER_BYTES} bytes"))));
    }
    let order = serde_json::from_slice(&line)
        .map_err(|error| error.to_string())
        .and_then(checked);
    Ok(Some(order))
}

fn checked(order: Order) -> Result<Order, String> {
    if let Order::Start(start) = &order {
        if start.id.is_empty() || start.id.len() > 128 {
            return Err("an app's id has 1 to 128 bytes".into());
        }
        // The engine's addresses end at 4 GB, and its lengths fit well within.
        if !(1..=1024).contains(&start.memory_mb) {
            return Err("an app's memory is 1 to 1024 MB".into());
        }
    }
    Ok(order)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn refusals(input: &str) -> Vec<Option<String>> {
        let mut input = input.as_bytes();
        std::iter::from_fn(|| next_order(&mut input).unwrap())
            .map(Result::err)
            .collect()
    }

    #[test]
    fn a_bad_line_is_refused_and_the_next_one_read() {
        let stop = r#"{"stop":{"id":"sanctum.example","withinMs":5}}"#;
        let start = r#"{"start":{"id":"a","package":"/p","core":"/c","memoryMb":0}}"#;
        let long = " ".repeat(3 * ORDER_BYTES);
        for bad in ["", "{", "null", "\u{0}", r#"{"stop":{}}"#, start, &long] {
            let said = refusals(&format!("{bad}\n{stop}\n"));
            assert_eq!(said.len(), 2, "{bad:.20}");
            assert!(said[0].is_some(), "{bad:.20}");
            assert_eq!(said[1], None, "{bad:.20}");
        }
    }

    #[test]
    fn fields_it_does_not_know_are_ignored() {
        let start = r#"{"start":{"id":"a","package":"/p","core":"/c","memoryMb":64,"more":true}}"#;
        assert_eq!(refusals(start), [None]);
    }

    #[test]
    fn no_report_is_too_long_however_json_writes_it() {
        // The longest id an order may have, at its longest.
        let id = || "\u{1}".repeat(128);
        for character in [
            "\u{1}", "\0", "\u{1f}", "\n", "\"", "\\", "x", "é", "→", "😀", "\u{7f}",
        ] {
            for lead in ["", "x", "xx", "\u{1}x\n"] {
                let long = lead.to_owned() + &character.repeat(100_000);
                let text = fitting(long.clone());
                let shown = text.strip_suffix('…').unwrap();
                assert!(long.starts_with(shown));
                for report in [
                    Report::Log {
                        id: id(),
                        line: text.clone(),
                    },
                    Report::Ended {
                        id: id(),
                        code: i32::MIN,
                        reason: text.clone(),
                    },
                ] {
                    let written = serde_json::to_string(&report).unwrap().len() + 1;
                    assert!(written <= REPORT_BYTES, "{character:?}: {written}");
                    // And no more is cut than has to be.
                    assert!(written > REPORT_BYTES - 1024, "{character:?}: {written}");
                }
            }
        }
        let fits = "\u{1}".repeat((REPORT_BYTES - AROUND_TEXT) / 6);
        assert_eq!(fitting(fits.clone()), fits);
    }
}
