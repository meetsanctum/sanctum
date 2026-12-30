// The calls a box offers: everything an app's bundle can reach outside its
// JavaScript engine. A box is an engine with no files, environment or network
// of its own: it has a connection to the core, and to the devices its app may
// reach. The box program puts these on the global `sanctumBox` before it
// runs the bundle, which takes them and removes the global. It is the wall:
// app code is part of the bundle, so the program checks every argument as if
// anything could have sent it.
//
// Every call answers at once. What happens later comes to the listener given
// to `listen`, one event at a time. Around that the box program:
//
// - runs the engine's waiting jobs after the bundle and after each event,
//   until none is left, before the next event;
// - treats what is thrown out of the listener or a job as the end of the box,
//   and so a rejected promise still unhandled once the turn's jobs are done;
// - gives the engine the clock behind `Date`, in UTC, and interrupts a turn
//   that doesn't end, inside a call too, as in an endless SELECT.
//
// A failed call throws an Error whose message says why; a call whose comment
// names no failure doesn't fail. The program also has limits, on writes nobody
// takes, log lines, timers, connections and rows among others: past one it
// ends the box, saying which. A connection to a device is counted apart from
// those to the core, and what a device sends waits in the network while the
// box is busy, so no device holds up the core.
//
// Bytes cross as Uint8Arrays, both ways, and each is a copy its receiver keeps:
// the bundle holds on to a `data` event's bytes after the event, and the
// program has copied what `write` is given before it answers.

/** A value in the database, as SQLite keeps it. */
export type BoxValue = null | number | bigint | string | Uint8Array;

/** A URL's parts, named and written as the URL Standard's getters. */
export type BoxUrl = {
  href: string;
  origin: string;
  protocol: string;
  username: string;
  password: string;
  host: string;
  hostname: string;
  port: string;
  pathname: string;
  search: string;
  hash: string;
};

export type BoxEvent =
  /**
   * A connection is open, and takes writes. On one to a device, `address` is
   * the host's local address that the connection goes out from.
   */
  | { type: "connected"; connection: number; address?: string }
  /** Bytes that arrived on it, cut anywhere. */
  | { type: "data"; connection: number; bytes: Uint8Array }
  /**
   * It is over, or never opened: `error` says why when something failed. Where
   * the network or the device failed it starts with Node's name for that and a
   * colon, as in "ECONNREFUSED: …": ECONNREFUSED, ECONNRESET, ECONNABORTED,
   * EHOSTUNREACH, ENETUNREACH, ENETDOWN, ETIMEDOUT or EPIPE.
   * Nothing more arrives for it.
   */
  | { type: "closed"; connection: number; error?: string }
  /** A timer ran out. */
  | { type: "timer"; timer: number }
  /** The box is to stop: the app's stop hook gets `withinMs`. */
  | { type: "stop"; withinMs: number };

export type BoxCalls = {
  /**
   * The app this box runs, and its package's sanctum-app.json as it is on
   * disk.
   */
  app(): { id: string; manifest: Uint8Array };

  /** Takes every later event. Called once, before anything else can happen. */
  listen(listener: (event: BoxEvent) => void): void;

  /**
   * The box is over: 0 after a stop, else the failure `reason` says. Nothing
   * arrives after this, and the program takes the box down. Connections and
   * the database still open close with it.
   */
  end(code: number, reason: string): void;

  /** A line for the box's own log. */
  log(message: string): void;

  /**
   * Starts a connection to the core, answering with its id: a `connected`
   * event follows, or `closed` when the core doesn't listen.
   */
  connectCore(): number;

  /**
   * Starts a TCP connection to a device, answering with its id: a `connected`
   * event follows, or `closed` when the device can't be reached. `address` is
   * an IPv4 address in its one usual form, four decimal numbers with dots, and
   * `port` a whole number from 1 to 65535.
   *
   * The core says which addresses and ports the app may reach, by what it was
   * allowed, and may change it at any time. The program checks each connection
   * as it opens it, and never opens one to the computer it runs on or to an
   * address that is no single device's. One that isn't allowed is `closed`
   * with an `error` that says so, and so is an open one once its device is no
   * longer allowed: what was written and hadn't gone by then never goes, and
   * what had arrived and wasn't delivered never comes. Only a read already
   * handed to a turn as the change came can still reach the app, just after the
   * program has said that the change holds.
   *
   * An app has up to 128 connections to devices at once, those still opening or
   * closing among them. One more is `closed` with an `error` that says so, and
   * can be tried again later. A device that leaves over 1 MB of what was written
   * waiting has its connection closed.
   */
  connect(address: string, port: number): number;

  /**
   * Sends bytes on a connection, in order. What is written in one turn may go
   * together as the turn ends. A connection that isn't open drops them.
   */
  write(connection: number, bytes: Uint8Array): void;

  /**
   * Closes a connection, once what was written has gone. No event follows. A
   * device has 5 seconds to take it and close its side: some systems tell it
   * nothing of the closing before that, so an app says so in what it writes, as
   * a WebSocket does.
   */
  close(connection: number): void;

  /**
   * Opens the app's own SQLite file, creating it on first use, in WAL mode with
   * foreign keys on. `migrations` is the folder of Drizzle Kit's migrations,
   * as a path within the app's package, which the program reads and applies as
   * `migrateDatabase` does, refusing a folder that leads out of the package and
   * a database whose history this build doesn't have. Fails when any of that
   * does. `query`, `inTransaction` and `syncDatabase` fail while it isn't open.
   */
  openDatabase(migrations: string | null): void;

  /**
   * Runs one statement on it. `run` answers no rows, `get` the first row or
   * none, `all` and `values` every row; a row is its columns' values in order.
   * A statement that reads nothing answers no rows.
   *
   * Values bind and come back as with better-sqlite3 in a container: a number
   * binds as REAL, so 5 goes into a TEXT column as "5.0", a bigint as INTEGER,
   * a string as TEXT, a Uint8Array as a BLOB, and a `null` or missing
   * parameter as NULL. A stored integer comes back as a number, rounded past
   * 2^53.
   *
   * Fails on a statement SQLite refuses, on a text with more than one
   * statement, and on any that isn't a SELECT, INSERT, UPDATE, DELETE,
   * REPLACE, WITH, VALUES, BEGIN, COMMIT, END, ROLLBACK, SAVEPOINT or RELEASE.
   */
  query(
    sql: string,
    params: readonly BoxValue[],
    method: "run" | "all" | "values" | "get",
  ): { rows?: BoxValue[] | BoxValue[][] };

  /** Whether a statement has left a transaction open. */
  inTransaction(): boolean;

  /**
   * Checkpoints the write-ahead log into the database file and truncates it,
   * so what was committed survives a power cut. Fails when the database is
   * busy.
   */
  syncDatabase(): void;

  /** Closes the database. Does nothing when it isn't open. */
  closeDatabase(): void;

  /**
   * A `timer` event after at least `ms` milliseconds, once. Answers its id. A
   * timer of 0 ms or less is due at once, after what is already waiting.
   */
  setTimer(ms: number): number;

  /** A cleared timer sends no event. Clearing one that has run does nothing. */
  clearTimer(timer: number): void;

  /**
   * `length` bytes from the system's secure source. Fails above 65536.
   */
  random(length: number): Uint8Array;

  /** The SHA-256 of the bytes, as 32 bytes. */
  sha256(bytes: Uint8Array): Uint8Array;

  /**
   * The SHA-1 of the bytes, as 20 bytes: for the WebSocket handshake alone,
   * which is defined with it.
   */
  sha1(bytes: Uint8Array): Uint8Array;

  /** The SHA-512 of the bytes, as 64 bytes. */
  sha512(bytes: Uint8Array): Uint8Array;

  // The calls from here to `open` fail on a key, nonce, seed or signature of
  // another length than theirs, and on over 1 MB of anything but what is
  // hashed.

  /** The HMAC of the bytes with this hash: 32 or 64 bytes. */
  hmac(
    hash: "sha256" | "sha512",
    key: Uint8Array,
    bytes: Uint8Array,
  ): Uint8Array;

  /** The public key of a secret of 32 bytes, for X25519 (RFC 7748). */
  x25519Public(secret: Uint8Array): Uint8Array;

  /**
   * The 32 bytes both sides come to, from the secret of one and the public key
   * of the other. Fails where they are all zeros: a few public keys lead there
   * with every secret.
   */
  x25519(secret: Uint8Array, theirPublic: Uint8Array): Uint8Array;

  /** The public key of a seed of 32 bytes, for Ed25519 (RFC 8032). */
  ed25519Public(seed: Uint8Array): Uint8Array;

  /** The signature of the bytes, as 64 bytes. */
  ed25519Sign(seed: Uint8Array, bytes: Uint8Array): Uint8Array;

  /**
   * Whether the key signed the bytes so. It is strict: a signature written in
   * another way doesn't count, nor does a key or a signature with a point of
   * small order, which could hold for other bytes too.
   */
  ed25519Verify(
    publicKey: Uint8Array,
    bytes: Uint8Array,
    signature: Uint8Array,
  ): boolean;

  /**
   * The bytes encrypted with ChaCha20-Poly1305 (RFC 8439), and their tag of 16
   * bytes at the end, which vouches for `extra` too. The key has 32 bytes and
   * the nonce 12, and a key takes each nonce once.
   */
  seal(
    key: Uint8Array,
    nonce: Uint8Array,
    extra: Uint8Array,
    bytes: Uint8Array,
  ): Uint8Array;

  /**
   * What `seal` was given, or null where the tag doesn't hold. Fails on fewer
   * bytes than a tag has.
   */
  open(
    key: Uint8Array,
    nonce: Uint8Array,
    extra: Uint8Array,
    sealed: Uint8Array,
  ): Uint8Array | null;

  /** The text as UTF-8. */
  encodeUtf8(text: string): Uint8Array;

  /** Bytes that aren't UTF-8 decode as replacement characters. */
  decodeUtf8(bytes: Uint8Array): string;

  /**
   * The seconds east of UTC in an IANA time zone at a moment in ms, or null for
   * a zone it doesn't know. The rules come with the program, not from the
   * system, so every host answers alike.
   */
  zoneOffset(timeZone: string, at: number): number | null;

  /** `url` against `base`, as the URL Standard parses it, or null. */
  parseUrl(url: string, base?: string): BoxUrl | null;
};
