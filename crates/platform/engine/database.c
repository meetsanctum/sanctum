// The app's database: SQLite runs here, in the box's memory and time, over a
// file it reaches only through the program. shim.c includes this.
//
// The program knows three files by number, the database, its write-ahead log
// and its rollback journal, and keeps the size of each within a limit. Here
// is what an app's statements may do. An app that got past that could still
// reach nothing but its own file.

#include "sqlite3.h"

enum { DATA_FILE, LOG_FILE, JOURNAL_FILE };
// What the program answers for a change to a file.
enum { DONE, OVER_LIMIT, DISK_FULL, FAILED };

// Takes the file and gives the box the time to load. Answers how many KB the
// database may have, or with the length of what went wrong as a negative.
int32_t HOST(open_data)(void);
// The database is open, or failed to: the turn's time counts again.
void HOST(opened_data)(void);
void HOST(close_data)(void);
// The migrations in a folder of the package, each its time, its hash, how many
// statements it has and those, every text ended by a 0. Its length, or that of
// what went wrong as a negative.
int32_t HOST(migrations)(const char *folder, size_t length);
bool HOST(file_open)(int file, bool create);
void HOST(file_close)(int file);
// -1 where there is none.
int64_t HOST(file_size)(int file);
// How many bytes there were, or -1.
int32_t HOST(file_read)(int file, void *to, size_t length, int64_t at);
int HOST(file_write)(int file, const void *bytes, size_t length, int64_t at);
int HOST(file_truncate)(int file, int64_t size);
int HOST(file_sync)(int file);
int HOST(file_delete)(int file);

static sqlite3 *database;
// Set while the app's migrations run, which may change its tables.
static bool is_migrating;
// What was full when a change to a file was last refused.
static int refusal;

// The files

typedef struct {
  sqlite3_file base;
  int file;
} File;

static int numbered(sqlite3_file *file) { return ((File *)file)->file; }

static int changed(int answer, int failure) {
  if (answer == DONE) return SQLITE_OK;
  if (answer == FAILED) return failure;
  refusal = answer;
  return SQLITE_FULL;
}

static int file_close(sqlite3_file *file) {
  host_file_close(numbered(file));
  return SQLITE_OK;
}

static int file_read(sqlite3_file *file, void *to, int length,
                     sqlite3_int64 at) {
  int32_t read = host_file_read(numbered(file), to, length, at);
  if (read < 0) return SQLITE_IOERR_READ;
  if (read == length) return SQLITE_OK;
  memset((char *)to + read, 0, length - read);
  return SQLITE_IOERR_SHORT_READ;
}

static int file_write(sqlite3_file *file, const void *bytes, int length,
                      sqlite3_int64 at) {
  return changed(host_file_write(numbered(file), bytes, length, at),
                 SQLITE_IOERR_WRITE);
}

static int file_truncate(sqlite3_file *file, sqlite3_int64 size) {
  return changed(host_file_truncate(numbered(file), size),
                 SQLITE_IOERR_TRUNCATE);
}

static int file_sync(sqlite3_file *file, int flags) {
  return changed(host_file_sync(numbered(file)), SQLITE_IOERR_FSYNC);
}

static int file_size(sqlite3_file *file, sqlite3_int64 *size) {
  *size = host_file_size(numbered(file));
  return *size < 0 ? SQLITE_IOERR_FSTAT : SQLITE_OK;
}

// The program has locked the file for this box, which has one connection.
static int file_lock(sqlite3_file *file, int kind) { return SQLITE_OK; }

static int file_is_locked(sqlite3_file *file, int *is_locked) {
  *is_locked = 0;
  return SQLITE_OK;
}

static int file_control(sqlite3_file *file, int what, void *with) {
  return SQLITE_NOTFOUND;
}

static int file_sector(sqlite3_file *file) { return 4096; }

static int file_traits(sqlite3_file *file) { return 0; }

// Without shared memory for the log's index, which then is in the box's own.
static const sqlite3_io_methods file_methods = {
    .iVersion = 1,
    .xClose = file_close,
    .xRead = file_read,
    .xWrite = file_write,
    .xTruncate = file_truncate,
    .xSync = file_sync,
    .xFileSize = file_size,
    .xLock = file_lock,
    .xUnlock = file_lock,
    .xCheckReservedLock = file_is_locked,
    .xFileControl = file_control,
    .xSectorSize = file_sector,
    .xDeviceCharacteristics = file_traits,
};

static int system_open(sqlite3_vfs *system, const char *name,
                       sqlite3_file *file, int flags, int *opened) {
  file->pMethods = NULL;
  int kind = flags & SQLITE_OPEN_MAIN_DB        ? DATA_FILE
             : flags & SQLITE_OPEN_WAL          ? LOG_FILE
             : flags & SQLITE_OPEN_MAIN_JOURNAL ? JOURNAL_FILE
                                                : -1;
  if (kind < 0 || !host_file_open(kind, flags & SQLITE_OPEN_CREATE))
    return SQLITE_CANTOPEN;
  file->pMethods = &file_methods;
  ((File *)file)->file = kind;
  if (opened) *opened = flags;
  return SQLITE_OK;
}

static int kind_of(const char *name) {
  return !strcmp(name, "data-wal")       ? LOG_FILE
         : !strcmp(name, "data-journal") ? JOURNAL_FILE
                                         : DATA_FILE;
}

static int system_delete(sqlite3_vfs *system, const char *name, int sync) {
  int kind = kind_of(name);
  if (host_file_size(kind) < 0) return SQLITE_IOERR_DELETE_NOENT;
  return changed(host_file_delete(kind), SQLITE_IOERR_DELETE);
}

// An empty file counts as none, as on other systems.
static int system_access(sqlite3_vfs *system, const char *name, int flags,
                         int *is_there) {
  *is_there = host_file_size(kind_of(name)) > 0;
  return SQLITE_OK;
}

static int system_full_name(sqlite3_vfs *system, const char *name, int length,
                            char *full) {
  sqlite3_snprintf(length, full, "%s", name);
  return SQLITE_OK;
}

static int system_random(sqlite3_vfs *system, int length, char *to) {
  host_random(to, length);
  return length;
}

static int system_sleep(sqlite3_vfs *system, int microseconds) { return 0; }

static int system_time(sqlite3_vfs *system, sqlite3_int64 *ms) {
  // SQLite counts from noon in Greenwich on 24 November 4714 BC.
  *ms = host_now() / 1000000 + 210866760000000;
  return SQLITE_OK;
}

static int system_error(sqlite3_vfs *system, int length, char *to) { return 0; }

static sqlite3_vfs box_system = {
    .iVersion = 2,
    .szOsFile = sizeof(File),
    .mxPathname = 64,
    .zName = "box",
    .xOpen = system_open,
    .xDelete = system_delete,
    .xAccess = system_access,
    .xFullPathname = system_full_name,
    .xRandomness = system_random,
    .xSleep = system_sleep,
    .xGetLastError = system_error,
    .xCurrentTimeInt64 = system_time,
};

int sqlite3_os_init(void) { return sqlite3_vfs_register(&box_system, 1); }
int sqlite3_os_end(void) { return SQLITE_OK; }

// The statements

// What a statement may do once the app runs: read and change its own rows. In
// its migrations it may do all but name another file and end the transaction
// they are in, and of the connection's settings it changes only those of
// foreign keys, which drizzle-kit writes.
static int authorize(void *opaque, int action, const char *first,
                     const char *second, const char *schema,
                     const char *trigger) {
  switch (action) {
  case SQLITE_SELECT:
  case SQLITE_READ:
  case SQLITE_FUNCTION:
  case SQLITE_RECURSIVE:
  case SQLITE_SAVEPOINT:
    return SQLITE_OK;
  case SQLITE_TRANSACTION:
    return is_migrating ? SQLITE_DENY : SQLITE_OK;
  case SQLITE_INSERT:
  case SQLITE_UPDATE:
  case SQLITE_DELETE:
    if (is_migrating || !first || sqlite3_strnicmp(first, "sqlite_", 7))
      return SQLITE_OK;
    return SQLITE_DENY;
  case SQLITE_ATTACH:
  case SQLITE_DETACH:
    return SQLITE_DENY;
  case SQLITE_PRAGMA:
    if (is_migrating && first &&
        (!sqlite3_stricmp(first, "foreign_keys") ||
         !sqlite3_stricmp(first, "defer_foreign_keys") ||
         !sqlite3_stricmp(first, "foreign_key_check") ||
         // ALTER TABLE looks with it whether a new column's rules hold.
         !sqlite3_stricmp(first, "quick_check")))
      return SQLITE_OK;
    return SQLITE_DENY;
  default:
    return is_migrating ? SQLITE_OK : SQLITE_DENY;
  }
}

// Where the statement begins, after any comments.
static const char *beginning(const char *sql) {
  for (;;) {
    sql += strspn(sql, " \t\n\f\r");
    if (sql[0] == '-' && sql[1] == '-') {
      sql += strcspn(sql, "\n");
    } else if (sql[0] == '/' && sql[1] == '*') {
      const char *end = strstr(sql + 2, "*/");
      if (!end) return sql + strlen(sql);
      sql = end + 2;
    } else {
      return sql;
    }
  }
}

// Whether the statement begins with a word an app may use. SQLite has no
// question of its own for some, such as EXPLAIN and VACUUM.
static bool is_allowed(JSContext *ctx, const char *sql) {
  static const char *const allowed[] = {
      "SELECT", "INSERT", "UPDATE", "DELETE",   "REPLACE",   "WITH",    "VALUES",
      "BEGIN",  "COMMIT", "END",    "ROLLBACK", "SAVEPOINT", "RELEASE",
  };
  const char *word = beginning(sql);
  int length = 0;
  while ((word[length] | 32) >= 'a' && (word[length] | 32) <= 'z') length++;
  for (size_t i = 0; i < sizeof(allowed) / sizeof(*allowed); i++) {
    if (length == (int)strlen(allowed[i]) &&
        !sqlite3_strnicmp(word, allowed[i], length))
      return true;
  }
  if (length > 20) length = 20;
  JS_ThrowPlainError(ctx, "An app may not run %.*s statements on its database",
                     length ? length : 4, length ? word : "such");
  return false;
}

// Throws what SQLite says went wrong.
static JSValue failed(JSContext *ctx) {
  if (sqlite3_errcode(database) == SQLITE_FULL)
    return JS_ThrowPlainError(ctx, "%s",
                              refusal == DISK_FULL
                                  ? "The disk is full"
                                  : "The database is full: the app's data has "
                                    "reached its limit");
  return JS_ThrowPlainError(ctx, "%s", sqlite3_errmsg(database));
}

// The one statement in a text, or NULL once it has thrown why there is none.
static sqlite3_stmt *prepared(JSContext *ctx, const char *sql, size_t length) {
  sqlite3_stmt *statement = NULL, *another = NULL;
  const char *end = sql + length, *rest = sql;
  refusal = DONE;
  if (sqlite3_prepare_v2(database, sql, length + 1, &statement, &rest)) {
    failed(ctx);
    return NULL;
  }
  if (!statement) {
    JS_ThrowRangeError(ctx, "The supplied SQL string contains no statements");
    return NULL;
  }
  // Only more of nothing may follow: spaces, comments and semicolons. A 0 in
  // the text ends it for SQLite.
  while (rest < end) {
    if (*rest && !sqlite3_prepare_v2(database, rest, end - rest + 1, &another,
                                     &rest) &&
        !another)
      continue;
    sqlite3_finalize(another);
    sqlite3_finalize(statement);
    JS_ThrowRangeError(
        ctx, "The supplied SQL string contains more than one statement");
    return NULL;
  }
  return statement;
}

// Binds as better-sqlite3 does. Nothing here runs the app's code.
static bool bind(JSContext *ctx, sqlite3_stmt *statement, int at,
                 JSValueConst value) {
  size_t length;
  int answer = SQLITE_OK;
  if (JS_IsNull(value) || JS_IsUndefined(value)) {
    answer = sqlite3_bind_null(statement, at);
  } else if (JS_IsNumber(value)) {
    double number;
    JS_ToFloat64(ctx, &number, value);
    answer = sqlite3_bind_double(statement, at, number);
  } else if (JS_IsBigInt(value)) {
    int64_t integer;
    JS_ToBigInt64(ctx, &integer, value);
    JSValue same = JS_NewBigInt64(ctx, integer);
    bool fits = JS_IsStrictEqual(ctx, same, value);
    JS_FreeValue(ctx, same);
    if (!fits) {
      JS_ThrowRangeError(ctx, "The bound string, buffer, or bigint is too big");
      return false;
    }
    answer = sqlite3_bind_int64(statement, at, integer);
  } else if (JS_IsString(value)) {
    const char *text = text_of(ctx, value, &length);
    if (!text) return false;
    answer = sqlite3_bind_text64(statement, at, text, length, SQLITE_TRANSIENT,
                                 SQLITE_UTF8);
    JS_FreeCString(ctx, text);
  } else if (JS_GetTypedArrayType(value) == JS_TYPED_ARRAY_UINT8) {
    const uint8_t *bytes = bytes_argument(ctx, value, &length);
    if (!bytes) return false;
    answer = sqlite3_bind_blob64(statement, at, bytes, length, SQLITE_TRANSIENT);
  } else {
    JS_ThrowTypeError(ctx, "SQLite3 can only bind numbers, strings, bigints, "
                           "buffers, and null");
    return false;
  }
  if (answer != SQLITE_OK) failed(ctx);
  return answer == SQLITE_OK;
}

static JSValue column(JSContext *ctx, sqlite3_stmt *statement, int at) {
  switch (sqlite3_column_type(statement, at)) {
  case SQLITE_INTEGER:
    return JS_NewNumber(ctx, (double)sqlite3_column_int64(statement, at));
  case SQLITE_FLOAT:
    return JS_NewNumber(ctx, sqlite3_column_double(statement, at));
  case SQLITE_TEXT: {
    const uint8_t *text = sqlite3_column_text(statement, at);
    return decoded(ctx, text, sqlite3_column_bytes(statement, at));
  }
  case SQLITE_BLOB: {
    const uint8_t *bytes = sqlite3_column_blob(statement, at);
    return JS_NewUint8ArrayCopy(ctx, bytes, sqlite3_column_bytes(statement, at));
  }
  default:
    return JS_NULL;
  }
}

static JSValue row(JSContext *ctx, sqlite3_stmt *statement) {
  JSValue row = JS_NewArray(ctx);
  int count = sqlite3_column_count(statement);
  for (int i = 0; i < count; i++)
    JS_DefinePropertyValueUint32(ctx, row, i, column(ctx, statement, i),
                                 JS_PROP_C_W_E);
  return row;
}

enum { RUN, ALL, GET };

static JSValue answered(JSContext *ctx, sqlite3_stmt *statement, int method) {
  JSValue result = JS_NewObject(ctx);
  if (!sqlite3_column_count(statement)) method = RUN;
  JSValue rows = method == GET ? JS_UNDEFINED : JS_NewArray(ctx);
  int step;
  for (uint32_t n = 0; (step = sqlite3_step(statement)) == SQLITE_ROW; n++) {
    if (method == GET) {
      rows = row(ctx, statement);
      step = SQLITE_DONE;
      break;
    }
    if (method == ALL)
      JS_DefinePropertyValueUint32(ctx, rows, n, row(ctx, statement),
                                   JS_PROP_C_W_E);
  }
  JS_DefinePropertyValueStr(ctx, result, "rows", rows, JS_PROP_C_W_E);
  if (step == SQLITE_DONE) return result;
  JS_FreeValue(ctx, result);
  return failed(ctx);
}

static bool is_open(JSContext *ctx) {
  if (!database) JS_ThrowPlainError(ctx, "The database isn't open");
  return database;
}

CALL(query) {
  if (!is_open(ctx)) return JS_EXCEPTION;
  size_t length;
  int64_t given = 0;
  const char *name = text_argument(ctx, arguments[2], &length);
  if (!name) return JS_EXCEPTION;
  int method = !strcmp(name, "run")                              ? RUN
               : !strcmp(name, "all") || !strcmp(name, "values") ? ALL
               : !strcmp(name, "get")                            ? GET
                                                                 : -1;
  JS_FreeCString(ctx, name);
  if (method < 0)
    return JS_ThrowTypeError(ctx, "A query's method is run, all, values or get");
  // What isn't a plain array may have the app's code behind its items, and is
  // no list of values.
  if (!JS_IsArray(arguments[1]))
    return JS_ThrowTypeError(ctx, "A query takes a list of values");
  const char *sql = text_argument(ctx, arguments[0], &length);
  if (!sql) return JS_EXCEPTION;
  JSValue result = JS_EXCEPTION;
  JSValue *values = NULL;
  int64_t taken = 0;
  sqlite3_stmt *statement = NULL;
  if (!is_allowed(ctx, sql) || JS_GetLength(ctx, arguments[1], &given)) goto out;
  // Read before the statement is there: a getter among them runs the app's
  // code, which may ask for something else, or close the database.
  if (given > sqlite3_limit(database, SQLITE_LIMIT_VARIABLE_NUMBER, -1)) {
    JS_ThrowRangeError(ctx, "Too many parameter values were provided");
    goto out;
  }
  values = js_malloc(ctx, (given + 1) * sizeof(*values));
  if (!values) goto out;
  for (; taken < given; taken++) {
    values[taken] = JS_GetPropertyUint32(ctx, arguments[1], taken);
    if (JS_IsException(values[taken])) goto out;
  }
  if (!is_open(ctx)) goto out;
  statement = prepared(ctx, sql, length);
  if (!statement) goto out;
  int needed = sqlite3_bind_parameter_count(statement);
  if (given != needed) {
    JS_ThrowRangeError(ctx, "Too %s parameter values were provided",
                       given < needed ? "few" : "many");
    goto out;
  }
  for (int i = 0; i < given; i++)
    if (!bind(ctx, statement, i + 1, values[i])) goto out;
  result = answered(ctx, statement, method);
out:
  if (sqlite3_finalize(statement) != SQLITE_OK && !JS_IsException(result)) {
    JS_FreeValue(ctx, result);
    result = failed(ctx);
  }
  while (taken > 0) JS_FreeValue(ctx, values[--taken]);
  js_free(ctx, values);
  JS_FreeCString(ctx, sql);
  return result;
}

CALL(inTransaction) {
  if (!is_open(ctx)) return JS_EXCEPTION;
  return JS_NewBool(ctx, !sqlite3_get_autocommit(database));
}

// SQLite's own rule, which Node's keeps: the log goes to the database once it
// holds this many pages.
enum { FULL_LOG = 1000 };
// Bytes after which the log isn't written over from its beginning but cut.
enum { LARGE_LOG = 8 * 1024 * 1024 };

// After each commit. One that changed much leaves a log as large as that, and
// so does one that was undone. What fails here is tried again after the next.
static int committed(void *opaque, sqlite3 *database, const char *name,
                     int pages) {
  bool is_large = host_file_size(LOG_FILE) > LARGE_LOG;
  if (is_large || pages >= FULL_LOG)
    sqlite3_wal_checkpoint_v2(
        database, name,
        is_large ? SQLITE_CHECKPOINT_TRUNCATE : SQLITE_CHECKPOINT_PASSIVE, NULL,
        NULL);
  return SQLITE_OK;
}

CALL(syncDatabase) {
  if (!is_open(ctx)) return JS_EXCEPTION;
  refusal = DONE;
  if (sqlite3_wal_checkpoint_v2(database, NULL, SQLITE_CHECKPOINT_TRUNCATE,
                                NULL, NULL))
    return failed(ctx);
  return JS_UNDEFINED;
}

CALL(closeDatabase) {
  sqlite3_close(database);
  if (database) host_close_data();
  database = NULL;
  return JS_UNDEFINED;
}

// Opening

// Runs a statement of ours, or one of a migration's.
static bool ran(JSContext *ctx, const char *sql) {
  sqlite3_stmt *statement = prepared(ctx, sql, strlen(sql));
  if (!statement) return false;
  int step;
  while ((step = sqlite3_step(statement)) == SQLITE_ROW) continue;
  if (step != SQLITE_DONE) failed(ctx);
  sqlite3_finalize(statement);
  return step == SQLITE_DONE;
}

// Fails when a row refers to one that isn't there.
static bool keys_hold(JSContext *ctx, const char *app, const char *problem,
                      const char *when) {
  sqlite3_stmt *check = NULL;
  if (sqlite3_prepare_v2(database, "PRAGMA foreign_key_check", -1, &check,
                         NULL)) {
    failed(ctx);
    return false;
  }
  int step = sqlite3_step(check);
  if (step == SQLITE_ROW)
    JS_ThrowPlainError(ctx, "%s's database %s a broken foreign key in %s%s",
                       app, problem, sqlite3_column_text(check, 0), when);
  else if (step != SQLITE_DONE)
    failed(ctx);
  sqlite3_finalize(check);
  return step == SQLITE_DONE;
}

// Passes over a 0-ended text and answers it.
static const char *next(const char **at) {
  const char *text = *at;
  *at += strlen(text) + 1;
  return text;
}

// Moves past the migrations the database has, or fails when they aren't
// exactly the first of this build's.
static bool passed(JSContext *ctx, const char *app, const char **at,
                   const char *end) {
  sqlite3_stmt *applied = NULL;
  // No such table: none was applied.
  if (sqlite3_table_column_metadata(database, "main", "__drizzle_migrations",
                                    NULL, NULL, NULL, NULL, NULL, NULL))
    return true;
  if (sqlite3_prepare_v2(database,
                         "SELECT hash, created_at FROM __drizzle_migrations "
                         "ORDER BY created_at",
                         -1, &applied, NULL)) {
    failed(ctx);
    return false;
  }
  int step;
  bool is_known = true;
  while (is_known && (step = sqlite3_step(applied)) == SQLITE_ROW) {
    if (*at == end) {
      is_known = false;
      break;
    }
    double when = strtod(next(at), NULL);
    const char *hash = next(at);
    const char *had = (const char *)sqlite3_column_text(applied, 0);
    is_known = when == sqlite3_column_double(applied, 1) && had &&
               !strcmp(hash, had);
    for (int left = atoi(next(at)); left > 0; left--) next(at);
  }
  if (!is_known)
    JS_ThrowPlainError(ctx,
                       "%s's database migration history does not match this "
                       "build; it was written by a newer or different build",
                       app);
  else if (step != SQLITE_DONE)
    failed(ctx);
  sqlite3_finalize(applied);
  return is_known && step == SQLITE_DONE;
}

static bool recorded(JSContext *ctx, const char *when, const char *hash) {
  sqlite3_stmt *record = NULL;
  int answer = sqlite3_prepare_v2(database,
                                  "INSERT INTO __drizzle_migrations "
                                  "(hash, created_at) VALUES (?, ?)",
                                  -1, &record, NULL);
  if (!answer) {
    sqlite3_bind_text(record, 1, hash, -1, SQLITE_STATIC);
    sqlite3_bind_double(record, 2, strtod(when, NULL));
    answer = sqlite3_step(record);
  }
  if (answer != SQLITE_DONE) failed(ctx);
  sqlite3_finalize(record);
  return answer == SQLITE_DONE;
}

// Applies the migrations the database lacks, as the SDK's migrateDatabase does
// in Node, inside a transaction.
static bool migrated(JSContext *ctx, const char *app, const char *at,
                     const char *end) {
  if (!passed(ctx, app, &at, end)) return false;
  if (at == end) return true;
  // A key broken before these migrations isn't theirs to answer for.
  if (!keys_hold(ctx, app, "already has", "") ||
      !ran(ctx, "CREATE TABLE IF NOT EXISTS __drizzle_migrations ("
                "id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)"))
    return false;
  while (at < end) {
    const char *when = next(&at);
    const char *hash = next(&at);
    for (int left = atoi(next(&at)); left > 0; left--)
      if (!ran(ctx, next(&at))) return false;
    if (!recorded(ctx, when, hash)) return false;
  }
  // With foreign keys off, nothing else notices a migration leaving rows that
  // refer to nothing.
  return keys_hold(ctx, app, "has", " after its migrations");
}

static bool in_transaction(JSContext *ctx, const char *app, const char *at,
                           const char *end) {
  // drizzle-kit rebuilds a table by dropping it. With foreign keys on, that
  // deletes every row referring to it, and they change only out here.
  if (!ran(ctx, "PRAGMA foreign_keys = OFF") || !ran(ctx, "BEGIN IMMEDIATE"))
    return false;
  is_migrating = true;
  sqlite3_set_authorizer(database, authorize, NULL);
  bool is_done = migrated(ctx, app, at, end);
  sqlite3_set_authorizer(database, NULL, NULL);
  is_migrating = false;
  return is_done && ran(ctx, "COMMIT");
}

// An error of the program's, whose text it holds.
static bool program_failed(JSContext *ctx, int32_t answer) {
  char *reason = take(ctx, -answer);
  if (reason) JS_ThrowPlainError(ctx, "%s", reason);
  js_free(ctx, reason);
  return false;
}

static bool set_up(JSContext *ctx, int32_t kilobytes) {
  if (sqlite3_open_v2("data", &database,
                      SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, "box")) {
    if (database) failed(ctx);
    return false;
  }
  sqlite3_db_config(database, SQLITE_DBCONFIG_DEFENSIVE, 1, NULL);
  sqlite3_limit(database, SQLITE_LIMIT_ATTACHED, 0);
  // Its own lock comes before anything is read: with it, the log needs no
  // shared memory.
  if (!ran(ctx, "PRAGMA locking_mode = EXCLUSIVE") ||
      !ran(ctx, "PRAGMA journal_mode = WAL"))
    return false;
  char limit[64];
  sqlite3_stmt *size = NULL;
  int page = 4096;
  if (!sqlite3_prepare_v2(database, "PRAGMA page_size", -1, &size, NULL) &&
      sqlite3_step(size) == SQLITE_ROW)
    page = sqlite3_column_int(size, 0);
  sqlite3_finalize(size);
  sqlite3_snprintf(sizeof(limit), limit, "PRAGMA max_page_count = %lld",
                   (int64_t)kilobytes * 1024 / page);
  if (!ran(ctx, limit)) return false;
  sqlite3_wal_hook(database, committed, NULL);
  // The log has room for one transaction that changes every page, besides a
  // little: not for a whole one more that a killed box left there.
  if (host_file_size(LOG_FILE) > LARGE_LOG)
    sqlite3_wal_checkpoint_v2(database, NULL, SQLITE_CHECKPOINT_TRUNCATE, NULL,
                              NULL);
  return true;
}

static bool opened(JSContext *ctx, JSValueConst folder) {
  int32_t kilobytes = host_open_data();
  if (kilobytes < 0) return program_failed(ctx, kilobytes);
  if (!set_up(ctx, kilobytes)) return false;
  if (!JS_IsNull(folder)) {
    size_t length;
    const char *name = text_argument(ctx, folder, &length);
    if (!name) return false;
    int32_t size = host_migrations(name, length);
    JS_FreeCString(ctx, name);
    if (size < 0) return program_failed(ctx, size);
    char *migrations = take(ctx, size);
    char *app = take(ctx, host_app_id());
    bool is_done = migrations && app &&
                   in_transaction(ctx, app, migrations, migrations + size);
    js_free(ctx, migrations);
    js_free(ctx, app);
    if (!is_done) return false;
  }
  if (!ran(ctx, "PRAGMA foreign_keys = ON")) return false;
  sqlite3_set_authorizer(database, authorize, NULL);
  return true;
}

CALL(openDatabase) {
  if (database) return JS_ThrowPlainError(ctx, "The database is open already");
  if (!JS_IsNull(arguments[0]) && !JS_IsString(arguments[0]))
    return JS_ThrowTypeError(ctx, "This call takes a folder's path or null");
  bool is_ready = opened(ctx, arguments[0]);
  if (!is_ready) {
    // Closing rolls back what was under way.
    sqlite3_close(database);
    database = NULL;
    host_close_data();
  }
  host_opened_data();
  return is_ready ? JS_UNDEFINED : JS_EXCEPTION;
}
