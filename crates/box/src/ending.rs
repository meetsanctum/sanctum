//! How a box ends.

use std::any::Any;
use std::fmt;
use std::time::Duration;

use serde::Serialize;

use crate::limits;

/// Why a box is over: what the manager hears, and what stops the engine when a
/// call of the app's returns it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ending {
    pub code: i32,
    pub reason: String,
    pub cause: Cause,
}

/// What ended a box. An app must not be able to bring about `Program` at will:
/// what ends for it starts again without counting against the app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Cause {
    /// The app: it ended itself, was stopped, failed or went past a limit.
    App,
    /// The app went past its memory.
    Memory,
    /// This program, which failed at its own work or had no room for the app.
    Program,
}

impl Ending {
    pub fn failed(reason: impl Into<String>) -> Self {
        Self {
            code: 1,
            reason: reason.into(),
            cause: Cause::App,
        }
    }

    /// This program couldn't do its part.
    pub fn at_fault(reason: impl Into<String>) -> Self {
        Self {
            cause: Cause::Program,
            ..Self::failed(reason)
        }
    }

    /// This program failed at its own work for the box, with what a panic says.
    pub fn panicked(panic: &(dyn Any + Send)) -> Self {
        let said = panic
            .downcast_ref::<String>()
            .map(String::as_str)
            .or_else(|| panic.downcast_ref::<&str>().copied())
            .unwrap_or("no reason given");
        Self::at_fault(format!("The box program failed: {said}"))
    }

    pub fn stopped_late() -> Self {
        Self::failed("It didn't stop in time")
    }

    pub fn memory(megabytes: u32) -> Self {
        Self {
            cause: Cause::Memory,
            ..Self::failed(format!("It went over its {megabytes} MB of memory"))
        }
    }

    pub fn time(limit: Duration) -> Self {
        let seconds = limit.as_secs();
        Self::failed(if limit == limits::LOAD {
            format!("It took over {seconds} seconds to load")
        } else {
            format!("It worked for over {seconds} seconds without a pause")
        })
    }
}

impl fmt::Display for Ending {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.reason)
    }
}

impl std::error::Error for Ending {}
