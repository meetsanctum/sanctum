pub const SYSTEM: &str = "Windows";

pub fn name() -> Option<String> {
    std::env::var("COMPUTERNAME")
        .ok()
        .filter(|name| !name.is_empty())
}
