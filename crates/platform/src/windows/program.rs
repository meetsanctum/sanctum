//! Each program runs in a job that ends its processes when its last handle
//! closes. Only this process holds one, so that happens however it ends.

use std::io;
use std::os::windows::io::{AsHandle, AsRawHandle, OwnedHandle};
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, ExitStatus};
use std::ptr;

use windows_sys::Win32::Foundation::WAIT_TIMEOUT;
use windows_sys::Win32::System::Console::{CTRL_BREAK_EVENT, GenerateConsoleCtrlEvent};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, TH32CS_SNAPTHREAD, THREADENTRY32, Thread32First, Thread32Next,
};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject, TerminateJobObject,
};
use windows_sys::Win32::System::Threading::{
    BELOW_NORMAL_PRIORITY_CLASS, CREATE_NEW_PROCESS_GROUP, CREATE_SUSPENDED, OpenThread,
    ResumeThread, THREAD_SUSPEND_RESUME, WaitForSingleObject,
};

use super::{check, owned};
use crate::program::Ending;

/// What a program is started with beyond its command.
pub struct How {
    pub guarded: bool,
    pub background: bool,
}

/// A program and its descendants. Dropping it ends them.
pub struct Tree {
    job: OwnedHandle,
    program: OwnedHandle,
    id: u32,
    /// False for a program that ends with its input.
    asked: bool,
}

impl Tree {
    pub fn ask(&self) {
        if !self.asked {
            return;
        }
        // SAFETY: an open process handle. Both calls take nothing else by
        // pointer. An id with no live process behind it could reach the
        // whole console, so only a running program is asked.
        unsafe {
            if WaitForSingleObject(self.program.as_raw_handle(), 0) == WAIT_TIMEOUT {
                GenerateConsoleCtrlEvent(CTRL_BREAK_EVENT, self.id);
            }
        }
    }

    pub fn kill(&self) {
        // SAFETY: an open job handle.
        unsafe { TerminateJobObject(self.job.as_raw_handle(), 1) };
    }
}

impl Drop for Tree {
    fn drop(&mut self) {
        self.kill();
    }
}

pub fn spawn(mut command: Command, how: How) -> io::Result<(Tree, Child)> {
    if !command
        .get_envs()
        .any(|(name, _)| name.eq_ignore_ascii_case("SystemRoot"))
        && let Some(root) = std::env::var_os("SystemRoot")
    {
        command.env("SystemRoot", root);
    }
    let job = job()?;
    // A job needs no guard: it ends however this program does. Children of a
    // program below normal priority start below it too.
    let priority = if how.background {
        BELOW_NORMAL_PRIORITY_CLASS
    } else {
        0
    };
    // Suspended, so that it can't start a process outside the job; in a group
    // of its own, so that it can be asked to stop without this process.
    let mut child = command
        .creation_flags(CREATE_SUSPENDED | CREATE_NEW_PROCESS_GROUP | priority)
        .spawn()?;
    match contain(&job, &child) {
        Ok(program) => {
            let id = child.id();
            let asked = how.guarded;
            Ok((
                Tree {
                    job,
                    program,
                    id,
                    asked,
                },
                child,
            ))
        }
        Err(error) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(error)
        }
    }
}

fn job() -> io::Result<OwnedHandle> {
    // SAFETY: no attributes and no name; the result is a new handle, which
    // children don't inherit.
    let job = unsafe { owned(CreateJobObjectW(ptr::null(), ptr::null())) }?;
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    // SAFETY: the information class matches the structure and its size.
    check(unsafe {
        SetInformationJobObject(
            job.as_raw_handle(),
            JobObjectExtendedLimitInformation,
            (&raw const limits).cast(),
            size_of_val(&limits) as u32,
        )
    })?;
    Ok(job)
}

/// Puts the suspended program in the job, then lets it run.
fn contain(job: &OwnedHandle, child: &Child) -> io::Result<OwnedHandle> {
    // SAFETY: two open handles.
    check(unsafe { AssignProcessToJobObject(job.as_raw_handle(), child.as_raw_handle()) })?;
    let program = child.as_handle().try_clone_to_owned()?;
    resume(child.id())?;
    Ok(program)
}

/// std keeps the new process's thread to itself, so find it among all.
fn resume(process: u32) -> io::Result<()> {
    // SAFETY: the result is a new handle.
    let threads = unsafe { owned(CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0)) }?;
    let mut entry = THREADENTRY32 {
        dwSize: size_of::<THREADENTRY32>() as u32,
        ..Default::default()
    };
    // SAFETY: an open snapshot, and an entry that says its own size.
    let mut found = unsafe { Thread32First(threads.as_raw_handle(), &mut entry) };
    while found != 0 {
        if entry.th32OwnerProcessID == process {
            // SAFETY: the result is a new handle.
            let thread =
                unsafe { owned(OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID)) }?;
            // SAFETY: an open thread handle.
            if unsafe { ResumeThread(thread.as_raw_handle()) } == u32::MAX {
                return Err(io::Error::last_os_error());
            }
            return Ok(());
        }
        // SAFETY: as above.
        found = unsafe { Thread32Next(threads.as_raw_handle(), &mut entry) };
    }
    Err(io::Error::other("the new process has no thread"))
}

pub fn await_exit(child: &mut Child) {
    // The handle stays open, so the id isn't reused; waiting again returns at
    // once.
    let _ = child.wait();
}

pub fn ending(status: ExitStatus) -> Ending {
    status.code().map_or(Ending::Unknown, Ending::Code)
}
