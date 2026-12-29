use std::io;
use std::path::{Path, PathBuf};
use std::ptr;

use windows_sys::Win32::Security::Authorization::{SE_FILE_OBJECT, SetNamedSecurityInfoW};
use windows_sys::Win32::Security::{
    ACL, DACL_SECURITY_INFORMATION, GetSecurityDescriptorDacl, PROTECTED_DACL_SECURITY_INFORMATION,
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

#[cfg(test)]
mod tests {
    use windows_sys::Win32::Security::Authorization::GetNamedSecurityInfoW;
    use windows_sys::Win32::Security::PSECURITY_DESCRIPTOR;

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
}
