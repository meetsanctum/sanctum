//! The lock on an SQLite database's file that keeps every other program out.

use std::fs::{File, TryLockError};

use crate::sys;

/// Locks a database's file for this handle alone, until it is closed: against
/// another handle that asks here, also one of this program's, and against any
/// SQLite, which locks a part of the file by the system's own means.
pub fn lock(file: &File) -> Result<(), TryLockError> {
    file.try_lock()?;
    sys::database_lock::lock_for_sqlite(file)
}
