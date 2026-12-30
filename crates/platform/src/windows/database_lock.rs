use std::fs::{File, TryLockError};

/// Windows has one kind of lock, which nobody gets past.
pub fn lock_for_sqlite(_file: &File) -> Result<(), TryLockError> {
    Ok(())
}
