//! What cutting a connection over TCP takes.

/// Whether aborting a connection whose sending end was shut still discards what
/// the system has yet to send. Windows sends all of it then, so a connection
/// that may have to be cut has to keep that end open there.
pub const ABORTS_ONCE_SHUT: bool = cfg!(unix);
