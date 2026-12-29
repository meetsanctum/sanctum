use std::io;
use std::path::{Path, PathBuf};
use std::ptr;

use windows_sys::Win32::Security::Authorization::{
    GetNamedSecurityInfoW, SE_FILE_OBJECT, SetNamedSecurityInfoW,
};
use windows_sys::Win32::Security::{
    ACL, DACL_SECURITY_INFORMATION, EqualSid, GetSecurityDescriptorDacl,
    GetSecurityDescriptorOwner, OWNER_SECURITY_INFORMATION, PROTECTED_DACL_SECURITY_INFORMATION,
    PSECURITY_DESCRIPTOR, PSID,
};

use super::{check, security, wide};

pub fn default_path() -> io::Result<PathBuf> {
    std::env::var_os("LOCALAPPDATA")
        .map(|data| PathBuf::from(data).join("Sanctum"))
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "LOCALAPPDATA is not set"))
}

pub fn create(path: &Path) -> io::Result<()> {
    std::fs::create_dir_all(path)?;
    // Files and folders inside inherit the same single entry.
    let descriptor = security::only_me("OICI")?;
    check_owner(path, descriptor.0)?;
    let (mut present, mut defaulted) = (0, 0);
    let mut dacl: *mut ACL = ptr::null_mut();
    // SAFETY: the descriptor is alive, and only the locals are written to.
    check(unsafe {
        GetSecurityDescriptorDacl(descriptor.0, &mut present, &mut dacl, &mut defaulted)
    })?;
    let name = wide(path.as_os_str());
    // SAFETY: a zero-ended name, and a DACL inside the live descriptor.
    let error = unsafe {
        SetNamedSecurityInfoW(
            name.as_ptr(),
            SE_FILE_OBJECT,
            DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
            ptr::null_mut(),
            ptr::null_mut(),
            dacl,
            ptr::null(),
        )
    };
    if error != 0 {
        return Err(io::Error::from_raw_os_error(error as i32));
    }
    Ok(())
}

fn check_owner(path: &Path, mine: PSECURITY_DESCRIPTOR) -> io::Result<()> {
    let mut expected: PSID = ptr::null_mut();
    let mut defaulted = 0;
    // SAFETY: the descriptor is alive, and only the locals are written to.
    check(unsafe { GetSecurityDescriptorOwner(mine, &mut expected, &mut defaulted) })?;
    let mut owner: PSID = ptr::null_mut();
    let mut descriptor: PSECURITY_DESCRIPTOR = ptr::null_mut();
    // SAFETY: a zero-ended name, and locals to receive the owner and descriptor.
    let error = unsafe {
        GetNamedSecurityInfoW(
            wide(path.as_os_str()).as_ptr(),
            SE_FILE_OBJECT,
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
    let _descriptor = security::Local(descriptor);
    // SAFETY: both SIDs belong to descriptors that are still alive.
    if unsafe { EqualSid(owner, expected) } == 0 {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            format!("{} belongs to someone else", path.display()),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use windows_sys::Win32::Security::Authorization::{
        ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
    };

    use super::super::security::{Local, entries};
    use super::*;

    fn access(path: &Path) -> String {
        let mut descriptor: PSECURITY_DESCRIPTOR = ptr::null_mut();
        // SAFETY: a zero-ended name, and a local to write to.
        let error = unsafe {
            GetNamedSecurityInfoW(
                wide(path.as_os_str()).as_ptr(),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION,
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                &mut descriptor,
            )
        };
        assert_eq!(error, 0);
        entries(Local(descriptor).0)
    }

    #[test]
    fn the_folder_and_what_is_in_it_are_open_to_this_person_alone() {
        let folder = std::env::temp_dir().join(format!("sanctum-acl-{}", std::process::id()));
        create(&folder).unwrap();
        std::fs::write(folder.join("file"), "").unwrap();

        let of_folder = access(&folder);
        let of_file = access(&folder.join("file"));
        let mine = entries(security::only_me("OICI").unwrap().0);
        std::fs::remove_dir_all(&folder).unwrap();

        // One entry, for this person, which the file inherits.
        assert_eq!(of_folder, mine);
        assert_eq!(of_file.matches('(').count(), 1, "{of_file}");
        assert_eq!(of_file.rsplit(';').next(), mine.rsplit(';').next());
    }

    #[test]
    fn a_folder_owner_must_match_the_expected_user() {
        let folder = std::env::temp_dir().join(format!("sanctum-owner-{}", std::process::id()));
        create(&folder).unwrap();
        let mine = security::only_me("").unwrap();
        check_owner(&folder, mine.0).unwrap();

        // Neither LocalSystem nor LocalService is the interactive user.
        for owner in ["O:SY", "O:LS"] {
            let mut descriptor = ptr::null_mut();
            // SAFETY: a zero-ended string and a local to receive the descriptor.
            check(unsafe {
                ConvertStringSecurityDescriptorToSecurityDescriptorW(
                    wide(owner.as_ref()).as_ptr(),
                    SDDL_REVISION_1,
                    &mut descriptor,
                    ptr::null_mut(),
                )
            })
            .unwrap();
            let other = Local(descriptor);
            assert_eq!(
                check_owner(&folder, other.0).unwrap_err().kind(),
                io::ErrorKind::PermissionDenied
            );
        }
        std::fs::remove_dir_all(folder).unwrap();
    }
}
