use std::io;

/// Handles have no limit that a program would reach.
pub fn allow(_needed: u32) -> io::Result<()> {
    Ok(())
}
