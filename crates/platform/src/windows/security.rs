//! Access for the person running this and nobody else.

use std::io;
use std::os::windows::io::AsRawHandle;
use std::ptr;

use windows_sys::Win32::Foundation::{HANDLE, LocalFree};
use windows_sys::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, GetSecurityInfo,
    SDDL_REVISION_1, SE_KERNEL_OBJECT,
};
use windows_sys::Win32::Security::{
    EqualSid, GetTokenInformation, OWNER_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, PSID,
    TOKEN_QUERY, TOKEN_USER, TokenUser,
};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

use super::{check, owned};

/// Memory the system allocated, freed when dropped.
pub struct Local(pub *mut core::ffi::c_void);

impl Drop for Local {
    fn drop(&mut self) {
        // SAFETY: the pointer came from a call that says to free it with
        // LocalFree, or is null, which LocalFree ignores.
        unsafe { LocalFree(self.0) };
    }
}

/// The characters of a zero-ended string.
///
/// # Safety
///
/// `text` must point to one that outlives the slice.
unsafe fn characters<'a>(text: *const u16) -> &'a [u16] {
    // SAFETY: the caller says every read up to the zero is in the string.
    unsafe {
        let length = (0..).take_while(|&i| *text.add(i) != 0).count();
        std::slice::from_raw_parts(text, length)
    }
}

/// The current user's `TOKEN_USER`, in words so that it is aligned.
struct User(Vec<u64>);

impl User {
    fn current() -> io::Result<Self> {
        let mut token: HANDLE = ptr::null_mut();
        // SAFETY: the process's own pseudo handle, and a local to write to.
        check(unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) })?;
        // SAFETY: a new handle from the call above.
        let token = unsafe { owned(token) }?;
        let mut buffer = vec![0u64; 32];
        let mut length = 0;
        // SAFETY: the length given is the buffer's, in bytes.
        check(unsafe {
            GetTokenInformation(
                token.as_raw_handle(),
                TokenUser,
                buffer.as_mut_ptr().cast(),
                (buffer.len() * size_of::<u64>()) as u32,
                &mut length,
            )
        })?;
        Ok(Self(buffer))
    }

    fn sid(&self) -> PSID {
        // SAFETY: GetTokenInformation filled the aligned buffer with a
        // TOKEN_USER, whose SID lies in the same buffer.
        unsafe { (*self.0.as_ptr().cast::<TOKEN_USER>()).User.Sid }
    }
}

/// A security descriptor owned by the current user and open to them alone,
/// with `inherit` as its entry's inheritance flags.
pub fn only_me(inherit: &str) -> io::Result<Local> {
    let user = User::current()?;
    let mut text: *mut u16 = ptr::null_mut();
    // SAFETY: the SID lives as long as `user`; the string is freed below.
    check(unsafe { ConvertSidToStringSidW(user.sid(), &mut text) })?;
    let _text = Local(text.cast());
    // SAFETY: the string ends with a zero, and nothing past it is read.
    let sid = String::from_utf16_lossy(unsafe { characters(text) });
    let sddl = super::wide(format!("O:{sid}D:P(A;{inherit};FA;;;{sid})").as_ref());
    let mut descriptor: PSECURITY_DESCRIPTOR = ptr::null_mut();
    // SAFETY: a zero-ended string and a local to write to.
    check(unsafe {
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            sddl.as_ptr(),
            SDDL_REVISION_1,
            &mut descriptor,
            ptr::null_mut(),
        )
    })?;
    Ok(Local(descriptor))
}

/// Whether the current user owns the kernel object `handle` is open on.
pub fn owned_by_me(handle: HANDLE) -> io::Result<bool> {
    let user = User::current()?;
    let mut owner: PSID = ptr::null_mut();
    let mut descriptor: PSECURITY_DESCRIPTOR = ptr::null_mut();
    // SAFETY: the handle is open, and only the two locals are written to.
    let error = unsafe {
        GetSecurityInfo(
            handle,
            SE_KERNEL_OBJECT,
            OWNER_SECURITY_INFORMATION,
            &mut owner,
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null_mut(),
            &mut descriptor,
        )
    };
    if error != 0 {
        return Err(io::Error::from_raw_os_error(error as i32));
    }
    let _descriptor = Local(descriptor);
    // SAFETY: `owner` points into the descriptor, which is still alive.
    Ok(unsafe { EqualSid(owner, user.sid()) } != 0)
}

/// The entries of the descriptor's access list, as text.
#[cfg(test)]
pub fn entries(descriptor: PSECURITY_DESCRIPTOR) -> String {
    use windows_sys::Win32::Security::Authorization::ConvertSecurityDescriptorToStringSecurityDescriptorW;
    use windows_sys::Win32::Security::DACL_SECURITY_INFORMATION;

    let mut text: *mut u16 = ptr::null_mut();
    // SAFETY: a live descriptor; the string is freed below.
    check(unsafe {
        ConvertSecurityDescriptorToStringSecurityDescriptorW(
            descriptor,
            SDDL_REVISION_1,
            DACL_SECURITY_INFORMATION,
            &mut text,
            ptr::null_mut(),
        )
    })
    .unwrap();
    let _text = Local(text.cast());
    // SAFETY: the string ends with a zero, and nothing past it is read.
    let text = String::from_utf16_lossy(unsafe { characters(text) });
    // Without the list's own flags.
    text[text.find('(').unwrap()..].to_owned()
}
