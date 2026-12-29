//! How many files, connections included, this program may have open.

use std::io;

use crate::sys;

/// Lets this program have `needed` files open at once, where the system starts
/// programs with fewer. It never lowers the limit, nor asks for more than
/// needed. Where the system allows fewer, this raises the limit as far as it
/// goes and fails, saying how far that is.
pub fn allow(needed: u32) -> io::Result<()> {
    sys::open_files::allow(needed)
}
