//! What the manager and this program say to each other: one JSON object per
//! line, orders on standard input and reports on standard output.

use std::io::{self, BufRead, Read};
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// Bytes of an order.
const ORDER_BYTES: usize = 64 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Order {
    Start(Start),
    Stop(Stop),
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
}
