//! What a box may use besides the memory in its app's manifest. Going past one
//! ends the box, saying which.

use std::time::Duration;

/// For running the bundle and what it leaves waiting.
pub const LOAD: Duration = Duration::from_secs(15);
/// For each event after that.
pub const TURN: Duration = Duration::from_secs(2);

/// Timers set and not run yet.
pub const TIMERS: usize = 10_000;
/// Connections open, opening or still sending what was written. An app needs one
/// connection, and a second while the last one ends.
pub const CONNECTIONS: usize = 4;
/// The files a connection takes of those a program may have open: three handles
/// on its socket, and the two ends of the pipe that closes it.
pub const CONNECTION_FILES: usize = 5;
/// Bytes written that nobody has taken. A message to the core has at most
/// 1 MB.
pub const WAITING_BYTES: usize = 16 * 1024 * 1024;
/// Connections to devices open, opening or closing. Past it one more is refused,
/// and the box goes on: devices that go silent together have two each for a
/// while.
pub const DEVICE_CONNECTIONS: usize = 128;
/// Those, and the ones that are over without the app having heard so, such as
/// refused ones. Past it the box ends.
pub const DEVICE_LINKS: usize = 2_000;
/// The files they take besides one each: what waits for them, and wakes that.
pub const DEVICE_FILES: usize = 4;
/// Connections to devices started within `CONNECT_WINDOW`.
pub const CONNECTS: u32 = 2_000;
pub const CONNECT_WINDOW: Duration = Duration::from_secs(10);
/// How long a device may take to connect.
pub const CONNECT: Duration = Duration::from_secs(30);
/// How long a connection the app closed may take to send the rest and hear that
/// the device closed it too.
pub const CLOSE: Duration = Duration::from_secs(5);
/// Bytes written to one device that it hasn't taken. Past it that connection
/// ends, and not the box. All a box's together have `WAITING_BYTES`, apart from
/// the core's.
pub const DEVICE_WAITING_BYTES: usize = 1024 * 1024;
/// Bytes read from a device at once, and how many such reads wait for the box.
/// What it sends beyond them stays in the network.
pub const DEVICE_CHUNK: usize = 16 * 1024;
pub const DEVICE_CHUNKS: usize = 2;
/// Log lines within `LOG_WINDOW`.
pub const LOG_LINES: u32 = 1_000;
pub const LOG_WINDOW: Duration = Duration::from_secs(10);
/// Bytes of one log line, or of the reason a box ends for: the rest is cut.
pub const LINE_BYTES: usize = 8 * 1024;
/// Bytes a call for encryption takes at once, besides those it hashes in parts:
/// such a call is over before the turn's time is looked at again.
pub const SECRET_BYTES: usize = 16 * 1024 * 1024;
/// Bytes of a URL to parse.
pub const URL_BYTES: usize = 1024 * 1024;

/// Bytes of an app's bundle and of its manifest.
pub const BUNDLE_BYTES: u64 = 16 * 1024 * 1024;
pub const MANIFEST_BYTES: u64 = 1024 * 1024;

/// The files a database takes of those a program may have open: its own, its
/// log, its journal and, for a moment, their folder.
pub const DATABASE_FILES: usize = 4;
/// The bytes of a database's page, and what the log adds to each.
pub const PAGE: u64 = 4096;
pub const PAGE_HEAD: u64 = 24;
/// Bytes of the log for what waits there from earlier transactions, besides
/// room for one that changes every page. The engine empties it after 1,000
/// pages, 4 MB.
pub const LOG_WAITS: u64 = 8 * 1024 * 1024;
/// Bytes of the name of a package's folder of migrations.
pub const FOLDER_BYTES: u32 = 1024;
/// For what the database reads, writes and syncs in each turn, besides the
/// turn's own time: other programs may keep the disk busy, and a memory card
/// can stand still for seconds.
pub const DISK: Duration = Duration::from_secs(10);
/// Bytes of a package's migrations, together.
pub const MIGRATIONS_BYTES: u64 = 4 * 1024 * 1024;

/// How long a box that was stopped may go on past the time it was given.
pub const STOP_GRACE: Duration = Duration::from_millis(500);
/// How long a box that is over waits for what it wrote to be taken.
pub const LAST_WRITES: Duration = Duration::from_millis(500);
