pub const SYSTEM: &str = if cfg!(target_os = "macos") {
    "macOS"
} else {
    "Linux"
};

pub fn name() -> Option<String> {
    let mut name = [0u8; 256];
    // SAFETY: the length given is the buffer's.
    if unsafe { libc::gethostname(name.as_mut_ptr().cast(), name.len()) } != 0 {
        return None;
    }
    let length = name.iter().position(|&byte| byte == 0)?;
    let name = String::from_utf8_lossy(&name[..length]).into_owned();
    (!name.is_empty()).then_some(name)
}
