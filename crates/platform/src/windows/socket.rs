//! Named pipes, opened for overlapped I/O: a pipe opened otherwise makes a
//! write wait for a read another thread has pending.

use std::io::{self, Read, Write};
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::os::windows::io::{AsRawHandle, OwnedHandle};
use std::path::{Path, PathBuf};
use std::ptr;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{
    ERROR_ACCESS_DENIED, ERROR_BROKEN_PIPE, ERROR_IO_PENDING, ERROR_NO_DATA,
    ERROR_OPERATION_ABORTED, ERROR_PIPE_BUSY, ERROR_PIPE_CONNECTED, ERROR_PIPE_NOT_CONNECTED,
    GENERIC_READ, GENERIC_WRITE, HANDLE, WAIT_TIMEOUT,
};
use windows_sys::Win32::Security::SECURITY_ATTRIBUTES;
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, FILE_FLAG_FIRST_PIPE_INSTANCE, FILE_FLAG_OVERLAPPED, OPEN_EXISTING,
    PIPE_ACCESS_DUPLEX, ReadFile, SECURITY_IDENTIFICATION, SECURITY_SQOS_PRESENT, WriteFile,
};
use windows_sys::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows_sys::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, PIPE_REJECT_REMOTE_CLIENTS, PIPE_UNLIMITED_INSTANCES,
    WaitNamedPipeW,
};
use windows_sys::Win32::System::Threading::{CreateEventW, WaitForSingleObject};

use super::{check, owned, security, wide};

const PREFIX: &str = r"\\.\pipe\";
/// A pipe's name is made from the path, which the system takes whole.
pub const LONGEST_PATH: Option<usize> = None;
/// How long connecting waits while every instance of a pipe is taken.
const BUSY: Duration = Duration::from_secs(5);

pub fn address(path: &Path) -> PathBuf {
    let given: Vec<u16> = path.as_os_str().encode_wide().collect();
    let prefix: Vec<u16> = PREFIX.encode_utf16().collect();
    if given.starts_with(&prefix) {
        return path.to_owned();
    }
    // A pipe's name may hold anything but a backslash.
    let slashed = given.iter().map(|&unit| {
        if unit == u16::from(b'\\') {
            u16::from(b'/')
        } else {
            unit
        }
    });
    let name: Vec<u16> = prefix.iter().copied().chain(slashed).collect();
    std::ffi::OsString::from_wide(&name).into()
}

pub struct Listener {
    name: Vec<u16>,
    /// The instance the next client connects to.
    next: Mutex<OwnedHandle>,
}

impl Listener {
    pub fn bind(path: &Path) -> io::Result<Self> {
        let name = wide(address(path).as_os_str());
        // The system refuses a first instance of a name that has one, and a
        // name goes with the last handle on it: nothing stale stays behind.
        let next = instance(&name, FILE_FLAG_FIRST_PIPE_INSTANCE).map_err(|error| {
            if error.raw_os_error() == Some(ERROR_ACCESS_DENIED as i32) {
                io::ErrorKind::AddrInUse.into()
            } else {
                error
            }
        })?;
        Ok(Self {
            name,
            next: Mutex::new(next),
        })
    }

    pub fn accept(&self) -> io::Result<Stream> {
        let mut next = self.next.lock().unwrap_or_else(PoisonError::into_inner);
        let pipe = next.as_raw_handle();
        // SAFETY: an open pipe, and `overlapped` waits out the operation.
        let connected = overlapped(pipe, None, |state| unsafe { ConnectNamedPipe(pipe, state) });
        match connected.map_err(|error| (error.raw_os_error().map(|code| code as u32), error)) {
            // Connected already, and perhaps gone again with data to read.
            Ok(_) | Err((Some(ERROR_PIPE_CONNECTED | ERROR_NO_DATA), _)) => {}
            Err((_, error)) => return Err(error),
        }
        let fresh = instance(&self.name, 0)?;
        Ok(Stream(std::mem::replace(&mut *next, fresh), None))
    }
}

fn instance(name: &[u16], first: u32) -> io::Result<OwnedHandle> {
    let descriptor = security::only_me("")?;
    let attributes = SECURITY_ATTRIBUTES {
        nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: descriptor.0,
        bInheritHandle: 0,
    };
    // SAFETY: a zero-ended name, and attributes that outlive the call; the
    // result is a new handle.
    unsafe {
        owned(CreateNamedPipeW(
            name.as_ptr(),
            PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | first,
            PIPE_REJECT_REMOTE_CLIENTS,
            PIPE_UNLIMITED_INSTANCES,
            64 * 1024,
            64 * 1024,
            0,
            &attributes,
        ))
    }
}

/// The pipe, and how long a read or write of it may take.
pub struct Stream(OwnedHandle, Option<Duration>);

pub fn set_timeout(stream: &mut Stream, timeout: Option<Duration>) -> io::Result<()> {
    if timeout.is_some_and(|timeout| timeout.is_zero()) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    stream.1 = timeout;
    Ok(())
}

pub fn connect(path: &Path) -> io::Result<Stream> {
    let name = wide(address(path).as_os_str());
    let started = Instant::now();
    loop {
        // SAFETY: a zero-ended name; the result is a new handle. The flags
        // let a server learn who connects but not act as them.
        let pipe = unsafe {
            owned(CreateFileW(
                name.as_ptr(),
                GENERIC_READ | GENERIC_WRITE,
                0,
                ptr::null(),
                OPEN_EXISTING,
                FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION,
                ptr::null_mut(),
            ))
        };
        match pipe {
            Ok(pipe) => {
                // Anyone can take a free pipe name, so see whose this is.
                if !security::owned_by_me(pipe.as_raw_handle())? {
                    return Err(io::Error::new(
                        io::ErrorKind::PermissionDenied,
                        "the pipe belongs to someone else",
                    ));
                }
                return Ok(Stream(pipe, None));
            }
            Err(error)
                if error.raw_os_error() == Some(ERROR_PIPE_BUSY as i32)
                    && started.elapsed() < BUSY =>
            {
                // SAFETY: a zero-ended name. Whatever it returns, try again.
                unsafe { WaitNamedPipeW(name.as_ptr(), 100) };
            }
            Err(error) => return Err(error),
        }
    }
}

impl Stream {
    pub fn try_clone(&self) -> io::Result<Self> {
        Ok(Self(self.0.try_clone()?, self.1))
    }
}

/// Runs one overlapped operation to its end and returns the bytes it moved,
/// cancelling it if it takes longer than `timeout`.
fn overlapped(
    handle: HANDLE,
    timeout: Option<Duration>,
    start: impl FnOnce(*mut OVERLAPPED) -> i32,
) -> io::Result<u32> {
    // SAFETY: a manual-reset event with no name; the result is a new handle.
    let event = unsafe { owned(CreateEventW(ptr::null(), 1, 0, ptr::null())) }?;
    let mut state = OVERLAPPED {
        hEvent: event.as_raw_handle(),
        ..Default::default()
    };
    if start(&mut state) == 0 {
        let error = io::Error::last_os_error();
        if error.raw_os_error() != Some(ERROR_IO_PENDING as i32) {
            return Err(error);
        }
    }
    let late = timeout.is_some_and(|timeout| {
        let millis = u32::try_from(timeout.as_millis()).unwrap_or(u32::MAX - 1);
        // SAFETY: an open event.
        unsafe { WaitForSingleObject(event.as_raw_handle(), millis) == WAIT_TIMEOUT }
    });
    if late {
        // SAFETY: an open handle and the state of the operation under way on
        // it. One that has just ended is left as it is.
        unsafe { CancelIoEx(handle, &state) };
    }
    let mut moved = 0;
    // SAFETY: waits until the operation is over, so `state` and the buffer the
    // caller borrowed outlive the system's use of them.
    match check(unsafe { GetOverlappedResult(handle, &state, &mut moved, 1) }) {
        Err(error) if late && error.raw_os_error() == Some(ERROR_OPERATION_ABORTED as i32) => {
            Err(io::ErrorKind::TimedOut.into())
        }
        result => result.map(|()| moved),
    }
}

impl Read for Stream {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let pipe = self.0.as_raw_handle();
        let length = u32::try_from(buffer.len()).unwrap_or(u32::MAX);
        let into = buffer.as_mut_ptr();
        // SAFETY: the buffer holds `length` bytes until `overlapped` returns.
        let read = overlapped(pipe, self.1, |state| unsafe {
            ReadFile(pipe, into, length, ptr::null_mut(), state)
        });
        match read {
            Ok(read) => Ok(read as usize),
            Err(error)
                if matches!(
                    error.raw_os_error().map(|code| code as u32),
                    Some(ERROR_BROKEN_PIPE | ERROR_PIPE_NOT_CONNECTED)
                ) =>
            {
                Ok(0)
            }
            Err(error) => Err(error),
        }
    }
}

impl Write for Stream {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        // A write of nothing would look to the reader like the end.
        if buffer.is_empty() {
            return Ok(0);
        }
        let pipe = self.0.as_raw_handle();
        let length = u32::try_from(buffer.len()).unwrap_or(u32::MAX);
        // SAFETY: the buffer holds `length` bytes until `overlapped` returns.
        let written = overlapped(pipe, self.1, |state| unsafe {
            WriteFile(pipe, buffer.as_ptr(), length, ptr::null_mut(), state)
        })?;
        Ok(written as usize)
    }

    fn flush(&mut self) -> io::Result<()> {
        // Flushing a pipe waits for the reader to take everything.
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use windows_sys::Win32::Security::Authorization::{GetSecurityInfo, SE_KERNEL_OBJECT};
    use windows_sys::Win32::Security::{DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR};

    use super::super::security::{Local, entries};
    use super::*;

    #[test]
    fn a_pipe_is_open_to_this_person_alone() {
        let path = PathBuf::from(format!("sanctum-acl-{}", std::process::id()));
        let _listener = Listener::bind(&path).unwrap();
        let client = connect(&path).unwrap();
        let mut descriptor: PSECURITY_DESCRIPTOR = ptr::null_mut();

        // SAFETY: an open pipe, and a local to write to.
        let error = unsafe {
            GetSecurityInfo(
                client.0.as_raw_handle(),
                SE_KERNEL_OBJECT,
                DACL_SECURITY_INFORMATION,
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                &mut descriptor,
            )
        };

        assert_eq!(error, 0);
        let mine = security::only_me("").unwrap();
        assert_eq!(entries(Local(descriptor).0), entries(mine.0));
    }
}
