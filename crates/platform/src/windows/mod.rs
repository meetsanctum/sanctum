pub mod clock;
pub mod data_folder;
pub mod database_lock;
pub mod host;
pub mod no_links;
pub mod open_files;
pub mod program;
mod security;
pub mod socket;
pub mod stop;

use std::io;
use std::os::windows::io::{FromRawHandle, OwnedHandle};

use windows_sys::Win32::Foundation::{HANDLE, INVALID_HANDLE_VALUE};

/// Takes ownership of what a call that makes a handle returned.
///
/// # Safety
///
/// `handle` must be new and owned by nobody else, or null or invalid with the
/// thread's last error saying why.
unsafe fn owned(handle: HANDLE) -> io::Result<OwnedHandle> {
    if handle.is_null() || handle == INVALID_HANDLE_VALUE {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: a valid handle, which the caller says is ours alone.
    Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
}

/// The last error as a failure when a call returned zero.
fn check(result: i32) -> io::Result<()> {
    if result == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

fn wide(text: &std::ffi::OsStr) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    text.encode_wide().chain([0]).collect()
}
