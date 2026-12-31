// What the box program and QuickJS-ng say to each other. The program calls
// `start` with the bundle, then `deliver` for each event; the bundle calls the
// functions on `sanctumBox`, which packages/app-sdk/src/box-calls.ts describes,
// and each of them calls one of the program's functions below.
//
// All of this runs inside the box's own memory, so it is not the wall: the
// program checks what arrives there as if anything could have sent it. Here an
// argument's type is checked and never converted, because a conversion can call
// back into the app.
//
// The engine is never told how much memory or time it has. The program stops
// it from outside, and then nothing in this memory runs again.

#include <malloc.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

#include "quickjs.h"

#define EXPORT(name) __attribute__((export_name(#name))) void name
#define HOST(name)                                                             \
  __attribute__((import_module("box"), import_name(#name))) host_##name

// Copies the answer the call before left, which is `length` bytes long.
void HOST(take)(void *to, size_t length);
// Ends the box: something was thrown and nobody caught it.
_Noreturn void HOST(threw)(const char *text, size_t length, const char *stack,
                           size_t stack_length);
// Ends the box: it asked for more memory than there is.
_Noreturn void HOST(out_of_memory)(void);
_Noreturn void HOST(end)(double code, const char *reason, size_t length);
size_t HOST(app_id)(void);
size_t HOST(app_manifest)(void);
void HOST(log)(const char *text, size_t length);
double HOST(connect_core)(void);
double HOST(connect)(const char *address, size_t length, double port);
void HOST(write)(double connection, const uint8_t *bytes, size_t length);
void HOST(close)(double connection);
double HOST(set_timer)(double ms);
void HOST(clear_timer)(double timer);
void HOST(random)(void *to, size_t length);
void HOST(sha1)(const uint8_t *bytes, size_t length, uint8_t to[20]);
void HOST(sha256)(const uint8_t *bytes, size_t length, uint8_t *to);
// The length of the URL's parts, each ended by a 0, or -1 when it isn't one.
int32_t HOST(parse_url)(const char *url, size_t length, const char *base,
                        size_t base_length);
int64_t HOST(now)(void);
// The seconds east of UTC, or INT32_MIN for a zone nobody knows.
int32_t HOST(zone_offset)(const char *zone, size_t length, double at);

// How much of the stack in its memory the engine uses before a call throws a
// RangeError in the app, about 1500 calls deep. The build gives the stack more
// than that, and the program gives the machine's enough to get here first.
#define DEEPEST (512 * 1024)

// A promise that was rejected with nobody listening, newest first.
typedef struct Rejection {
  struct Rejection *next;
  JSValue promise;
  JSValue reason;
} Rejection;

// What the engine's C library would ask a system for. A box has none: the
// clock and the random bytes come through the options `start` gives, and what
// the engine prints before it gives up goes nowhere. With these here, the
// functions above are all this module imports.
int gettimeofday(struct timeval *to, void *zone) { __builtin_trap(); }
int clock_gettime(clockid_t clock, struct timespec *to) { __builtin_trap(); }
// A lock would wait with this for another thread, and there is none.
int __clock_nanosleep(clockid_t clock, int flags, const struct timespec *time,
                      struct timespec *left) {
  __builtin_trap();
}
int getentropy(void *to, size_t length) { __builtin_trap(); }
int printf(const char *format, ...) { return 0; }
int fprintf(FILE *file, const char *format, ...) { return 0; }
int putchar(int character) { return 0; }
int puts(const char *text) { return 0; }
int fputs(const char *text, FILE *file) { return 0; }
int fputc(int character, FILE *file) { return 0; }
int putc(int character, FILE *file) { return 0; }
int fflush(FILE *file) { return 0; }
// Where the C library would complain of a format it was built without; a real
// one brings its writes to a system with it.
char __stderr_FILE[256];

static JSRuntime *runtime;
static JSContext *context;
static JSValue listener;
static Rejection *rejections;

// The engine's memory. An allocation that fails ends the box instead of
// throwing something in the app, which could catch it and go on.
static void *granted(void *memory, size_t size) {
  if (!memory && size) host_out_of_memory();
  return memory;
}

static void *memory_calloc(void *opaque, size_t count, size_t size) {
  return granted(calloc(count, size), count && size);
}

static void *memory_malloc(void *opaque, size_t size) {
  return granted(malloc(size), size);
}

static void memory_free(void *opaque, void *memory) { free(memory); }

static void *memory_realloc(void *opaque, void *memory, size_t size) {
  return granted(realloc(memory, size), size);
}

static size_t memory_size(const void *memory) {
  return malloc_usable_size((void *)memory);
}

static const JSMallocFunctions memory = {
    memory_calloc, memory_malloc, memory_free, memory_realloc, memory_size,
};

static void *resize(JSRuntime *rt, void *opaque, void *bytes, size_t size) {
  (void)opaque;
  if (size == 0) {
    js_free_rt(rt, bytes);
    return NULL;
  }
  return js_realloc_rt(rt, bytes, size);
}

// The program's answer, with a 0 after it.
static char *take(JSContext *ctx, size_t length) {
  char *bytes = js_malloc(ctx, length + 1);
  if (!bytes) return NULL;
  host_take(bytes, length);
  bytes[length] = '\0';
  return bytes;
}

static JSValue take_bytes(JSContext *ctx, size_t length) {
  char *bytes = take(ctx, length);
  if (!bytes) return JS_EXCEPTION;
  return JS_NewUint8Array(ctx, (uint8_t *)bytes, length, resize, NULL, false);
}

static JSValue take_text(JSContext *ctx, size_t length) {
  char *text = take(ctx, length);
  if (!text) return JS_EXCEPTION;
  JSValue value = JS_NewStringLen(ctx, text, length);
  js_free(ctx, text);
  return value;
}

// The value's text as UTF-8, to be freed with JS_FreeCString. Half a surrogate
// pair, which UTF-8 can't say, is written in three bytes, as many as the
// replacement character it becomes. Only text with one is changed in place,
// and it is a copy: the engine hands out its own memory for ASCII alone.
static const char *text_of(JSContext *ctx, JSValueConst value, size_t *length) {
  const char *text = JS_ToCStringLen(ctx, length, value);
  if (!text) return NULL;
  uint8_t *at = (uint8_t *)text;
  for (size_t i = 0; i + 2 < *length; i++) {
    if (at[i] == 0xed && at[i + 1] >= 0xa0) {
      at[i] = 0xef;
      at[i + 1] = 0xbf;
      at[i + 2] = 0xbd;
    }
  }
  return text;
}

static const char *text_argument(JSContext *ctx, JSValueConst value,
                                 size_t *length) {
  if (!JS_IsString(value)) {
    JS_ThrowTypeError(ctx, "This call takes a string");
    return NULL;
  }
  return text_of(ctx, value, length);
}

static bool number_argument(JSContext *ctx, JSValueConst value,
                            double *number) {
  if (!JS_IsNumber(value)) {
    JS_ThrowTypeError(ctx, "This call takes a number");
    return false;
  }
  return JS_ToFloat64(ctx, number, value) == 0;
}

// Where the bytes are, until the engine runs again. A detached buffer and a
// view its buffer has shrunk away from fail.
static const uint8_t *bytes_argument(JSContext *ctx, JSValueConst value,
                                     size_t *length) {
  static const uint8_t none;
  if (JS_GetTypedArrayType(value) != JS_TYPED_ARRAY_UINT8) {
    JS_ThrowTypeError(ctx, "This call takes a Uint8Array");
    return NULL;
  }
  const uint8_t *bytes = JS_GetUint8Array(ctx, length, value);
  if (JS_HasException(ctx)) return NULL;
  return *length ? bytes : &none;
}

#define CALL(name)                                                             \
  static JSValue call_##name(JSContext *ctx, JSValueConst this_value,          \
                             int count, JSValueConst *arguments)

CALL(app) {
  JSValue app = JS_NewObject(ctx);
  JS_DefinePropertyValueStr(ctx, app, "id", take_text(ctx, host_app_id()),
                            JS_PROP_C_W_E);
  JS_DefinePropertyValueStr(ctx, app, "manifest",
                            take_bytes(ctx, host_app_manifest()),
                            JS_PROP_C_W_E);
  return app;
}

CALL(listen) {
  if (!JS_IsFunction(ctx, arguments[0]))
    return JS_ThrowTypeError(ctx, "This call takes a function");
  if (!JS_IsUndefined(listener))
    return JS_ThrowPlainError(ctx, "This box has a listener already");
  listener = JS_DupValue(ctx, arguments[0]);
  return JS_UNDEFINED;
}

CALL(end) {
  double code;
  size_t length;
  if (!number_argument(ctx, arguments[0], &code)) return JS_EXCEPTION;
  const char *reason = text_argument(ctx, arguments[1], &length);
  if (!reason) return JS_EXCEPTION;
  host_end(code, reason, length);
}

CALL(log) {
  size_t length;
  const char *text = text_argument(ctx, arguments[0], &length);
  if (!text) return JS_EXCEPTION;
  host_log(text, length);
  JS_FreeCString(ctx, text);
  return JS_UNDEFINED;
}

CALL(connectCore) { return JS_NewNumber(ctx, host_connect_core()); }

CALL(connect) {
  double port;
  size_t length;
  if (!number_argument(ctx, arguments[1], &port)) return JS_EXCEPTION;
  const char *address = text_argument(ctx, arguments[0], &length);
  if (!address) return JS_EXCEPTION;
  double connection = host_connect(address, length, port);
  JS_FreeCString(ctx, address);
  return JS_NewNumber(ctx, connection);
}

CALL(write) {
  double connection;
  size_t length;
  if (!number_argument(ctx, arguments[0], &connection)) return JS_EXCEPTION;
  const uint8_t *bytes = bytes_argument(ctx, arguments[1], &length);
  if (!bytes) return JS_EXCEPTION;
  host_write(connection, bytes, length);
  return JS_UNDEFINED;
}

CALL(close) {
  double connection;
  if (!number_argument(ctx, arguments[0], &connection)) return JS_EXCEPTION;
  host_close(connection);
  return JS_UNDEFINED;
}

CALL(setTimer) {
  double ms;
  if (!number_argument(ctx, arguments[0], &ms)) return JS_EXCEPTION;
  return JS_NewNumber(ctx, host_set_timer(ms));
}

CALL(clearTimer) {
  double timer;
  if (!number_argument(ctx, arguments[0], &timer)) return JS_EXCEPTION;
  host_clear_timer(timer);
  return JS_UNDEFINED;
}

CALL(random) {
  double length;
  if (!number_argument(ctx, arguments[0], &length)) return JS_EXCEPTION;
  if (!(length >= 0 && length <= 65536) || length != (uint32_t)length)
    return JS_ThrowRangeError(ctx, "This call gives 0 to 65536 bytes");
  uint8_t *bytes = js_malloc(ctx, (size_t)length + 1);
  if (!bytes) return JS_EXCEPTION;
  host_random(bytes, (size_t)length);
  return JS_NewUint8Array(ctx, bytes, (size_t)length, resize, NULL, false);
}

CALL(sha256) {
  size_t length;
  uint8_t hash[32];
  const uint8_t *bytes = bytes_argument(ctx, arguments[0], &length);
  if (!bytes) return JS_EXCEPTION;
  host_sha256(bytes, length, hash);
  return JS_NewUint8ArrayCopy(ctx, hash, sizeof(hash));
}

CALL(sha1) {
  size_t length;
  uint8_t hash[20];
  const uint8_t *bytes = bytes_argument(ctx, arguments[0], &length);
  if (!bytes) return JS_EXCEPTION;
  host_sha1(bytes, length, hash);
  return JS_NewUint8ArrayCopy(ctx, hash, sizeof(hash));
}

CALL(encodeUtf8) {
  size_t length;
  const char *text = text_argument(ctx, arguments[0], &length);
  if (!text) return JS_EXCEPTION;
  JSValue bytes = JS_NewUint8ArrayCopy(ctx, (const uint8_t *)text, length);
  JS_FreeCString(ctx, text);
  return bytes;
}

// How many bytes the character at `at` takes, or, when it isn't one, how many
// the Encoding Standard replaces together.
static size_t character(const uint8_t *at, size_t left, bool *is_valid) {
  uint8_t first = at[0], low = 0x80, high = 0xbf;
  size_t length = first < 0x80 ? 1 : first < 0xe0 ? 2 : first < 0xf0 ? 3 : 4;
  *is_valid = false;
  if ((first >= 0x80 && first < 0xc2) || first > 0xf4) return 1;
  if (first == 0xe0) low = 0xa0;
  if (first == 0xed) high = 0x9f;
  if (first == 0xf0) low = 0x90;
  if (first == 0xf4) high = 0x8f;
  for (size_t i = 1; i < length; i++) {
    if (i >= left || at[i] < low || at[i] > high) return i;
    low = 0x80;
    high = 0xbf;
  }
  *is_valid = true;
  return length;
}

// The engine reads bytes that aren't UTF-8 in a way of its own, so it is given
// the replacement characters.
static JSValue decoded(JSContext *ctx, const uint8_t *bytes, size_t length) {
  size_t needed = 0;
  bool is_valid, all_valid = true;
  for (size_t at = 0; at < length;) {
    size_t step = character(bytes + at, length - at, &is_valid);
    needed += is_valid ? step : 3;
    all_valid &= is_valid;
    at += step;
  }
  if (all_valid) return JS_NewStringLen(ctx, (const char *)bytes, length);
  char *text = js_malloc(ctx, needed);
  if (!text) return JS_EXCEPTION;
  char *to = text;
  for (size_t at = 0; at < length;) {
    size_t step = character(bytes + at, length - at, &is_valid);
    size_t size = is_valid ? step : 3;
    memcpy(to, is_valid ? (const char *)bytes + at : "\xef\xbf\xbd", size);
    to += size;
    at += step;
  }
  JSValue value = JS_NewStringLen(ctx, text, needed);
  js_free(ctx, text);
  return value;
}

CALL(decodeUtf8) {
  size_t length;
  const uint8_t *bytes = bytes_argument(ctx, arguments[0], &length);
  return bytes ? decoded(ctx, bytes, length) : JS_EXCEPTION;
}

CALL(parseUrl) {
  static const char *const names[] = {
      "href", "origin",   "protocol", "username", "password", "host", "hostname",
      "port", "pathname", "search",   "hash",
  };
  size_t length, base_length = 0;
  const char *base = NULL;
  const char *url = text_argument(ctx, arguments[0], &length);
  if (!url) return JS_EXCEPTION;
  if (!JS_IsUndefined(arguments[1])) {
    base = text_argument(ctx, arguments[1], &base_length);
    if (!base) {
      JS_FreeCString(ctx, url);
      return JS_EXCEPTION;
    }
  }
  int32_t answer = host_parse_url(url, length, base, base_length);
  JS_FreeCString(ctx, url);
  if (base) JS_FreeCString(ctx, base);
  if (answer < 0) return JS_NULL;
  char *parts = take(ctx, answer);
  if (!parts) return JS_EXCEPTION;
  JSValue result = JS_NewObject(ctx);
  const char *part = parts;
  for (size_t i = 0; i < sizeof(names) / sizeof(*names); i++) {
    JS_DefinePropertyValueStr(ctx, result, names[i], JS_NewString(ctx, part),
                              JS_PROP_C_W_E);
    part += strlen(part) + 1;
  }
  js_free(ctx, parts);
  return result;
}

CALL(zoneOffset) {
  double at;
  size_t length;
  if (!number_argument(ctx, arguments[1], &at)) return JS_EXCEPTION;
  const char *zone = text_argument(ctx, arguments[0], &length);
  if (!zone) return JS_EXCEPTION;
  int32_t offset = host_zone_offset(zone, length, at);
  JS_FreeCString(ctx, zone);
  return offset == INT32_MIN ? JS_NULL : JS_NewInt32(ctx, offset);
}

#include "database.c"
#include "encryption.c"

// The arguments each takes come as undefined where the app gives fewer.
static const JSCFunctionListEntry calls[] = {
    JS_CFUNC_DEF("app", 0, call_app),
    JS_CFUNC_DEF("listen", 1, call_listen),
    JS_CFUNC_DEF("end", 2, call_end),
    JS_CFUNC_DEF("log", 1, call_log),
    JS_CFUNC_DEF("connectCore", 0, call_connectCore),
    JS_CFUNC_DEF("connect", 2, call_connect),
    JS_CFUNC_DEF("write", 2, call_write),
    JS_CFUNC_DEF("close", 1, call_close),
    JS_CFUNC_DEF("openDatabase", 1, call_openDatabase),
    JS_CFUNC_DEF("query", 3, call_query),
    JS_CFUNC_DEF("inTransaction", 0, call_inTransaction),
    JS_CFUNC_DEF("syncDatabase", 0, call_syncDatabase),
    JS_CFUNC_DEF("closeDatabase", 0, call_closeDatabase),
    JS_CFUNC_DEF("setTimer", 1, call_setTimer),
    JS_CFUNC_DEF("clearTimer", 1, call_clearTimer),
    JS_CFUNC_DEF("random", 1, call_random),
    JS_CFUNC_DEF("sha256", 1, call_sha256),
    JS_CFUNC_DEF("sha1", 1, call_sha1),
    JS_CFUNC_DEF("sha512", 1, call_sha512),
    JS_CFUNC_DEF("hmac", 3, call_hmac),
    JS_CFUNC_DEF("x25519Public", 1, call_x25519Public),
    JS_CFUNC_DEF("x25519", 2, call_x25519),
    JS_CFUNC_DEF("ed25519Public", 1, call_ed25519Public),
    JS_CFUNC_DEF("ed25519Sign", 2, call_ed25519Sign),
    JS_CFUNC_DEF("ed25519Verify", 3, call_ed25519Verify),
    JS_CFUNC_DEF("seal", 4, call_seal),
    JS_CFUNC_DEF("open", 4, call_open),
    JS_CFUNC_DEF("encodeUtf8", 1, call_encodeUtf8),
    JS_CFUNC_DEF("decodeUtf8", 1, call_decodeUtf8),
    JS_CFUNC_DEF("parseUrl", 2, call_parseUrl),
    JS_CFUNC_DEF("zoneOffset", 2, call_zoneOffset),
};

// Ends the box with what was thrown. Its text comes from the app, whose code
// may run here once more, and may throw instead.
static _Noreturn void threw(JSContext *ctx, JSValue thrown) {
  static const char silent[] = "Something that can't be written as text was "
                               "thrown";
  size_t length = 0, stack_length = 0;
  const char *text = text_of(ctx, thrown, &length);
  if (!text) JS_FreeValue(ctx, JS_GetException(ctx));
  const char *stack = NULL;
  if (JS_IsError(thrown)) {
    JSValue value = JS_GetPropertyStr(ctx, thrown, "stack");
    if (JS_IsString(value)) stack = text_of(ctx, value, &stack_length);
  }
  if (text) host_threw(text, length, stack, stack_length);
  host_threw(silent, sizeof(silent) - 1, stack, stack_length);
}

// Runs what the turn left waiting, until nothing is left.
static void finish_turn(JSValue result) {
  if (JS_IsException(result)) threw(context, JS_GetException(context));
  JS_FreeValue(context, result);
  JSContext *ctx;
  int ran;
  while ((ran = JS_ExecutePendingJob(runtime, &ctx)) > 0) continue;
  if (ran < 0) threw(ctx, JS_GetException(ctx));
  if (!rejections) return;
  Rejection *first = rejections;
  while (first->next) first = first->next;
  threw(context, JS_DupValue(context, first->reason));
}

static void rejected(JSContext *ctx, JSValueConst promise, JSValueConst reason,
                     bool is_handled, void *opaque) {
  if (!is_handled) {
    Rejection *rejection = js_malloc(ctx, sizeof(*rejection));
    if (!rejection) return;
    rejection->promise = JS_DupValue(ctx, promise);
    rejection->reason = JS_DupValue(ctx, reason);
    rejection->next = rejections;
    rejections = rejection;
    return;
  }
  for (Rejection **at = &rejections; *at; at = &(*at)->next) {
    Rejection *rejection = *at;
    if (!JS_IsStrictEqual(ctx, rejection->promise, promise)) continue;
    *at = rejection->next;
    JS_FreeValue(ctx, rejection->promise);
    JS_FreeValue(ctx, rejection->reason);
    js_free(ctx, rejection);
    return;
  }
}

static int random_bytes(void *opaque, uint8_t *to, size_t length) {
  host_random(to, length);
  return 0;
}

static int64_t now(void *opaque) { return host_now(); }

static int utc(void *opaque, int64_t time) { return 0; }

// Starts the engine with nothing but the language and `sanctumBox`, and runs
// the bundle, `length` bytes of text. Answers whether it listens.
__attribute__((export_name("start"))) int start(size_t length) {
  static const JSRuntimeOptions options = {
      .version = JS_RUNTIME_OPTIONS_VERSION,
      .malloc_functions = &memory,
      .random_bytes = random_bytes,
      .realtime_clock = now,
      .monotonic_clock = now,
      .timezone_offset = utc,
  };
  runtime = JS_NewRuntime3(&options);
  if (!runtime) __builtin_trap();
  JS_SetMaxStackSize(runtime, DEEPEST);
  JS_SetHostPromiseRejectionTracker(runtime, rejected, NULL);
  JSContext *ctx = context = JS_NewContextRaw(runtime);
  if (!ctx || JS_AddIntrinsicBaseObjects(ctx) || JS_AddIntrinsicDate(ctx) ||
      JS_AddIntrinsicEval(ctx) || JS_AddIntrinsicRegExp(ctx) ||
      JS_AddIntrinsicJSON(ctx) || JS_AddIntrinsicProxy(ctx) ||
      JS_AddIntrinsicMapSet(ctx) || JS_AddIntrinsicTypedArrays(ctx) ||
      JS_AddIntrinsicPromise(ctx) || JS_AddIntrinsicWeakRef(ctx))
    __builtin_trap();
  listener = JS_UNDEFINED;
  JSValue box = JS_NewObject(ctx);
  JSValue global = JS_GetGlobalObject(ctx);
  if (JS_SetPropertyFunctionList(ctx, box, calls,
                                 sizeof(calls) / sizeof(*calls)) ||
      JS_DefinePropertyValueStr(ctx, global, "sanctumBox", box,
                                JS_PROP_C_W_E) < 0)
    __builtin_trap();
  JS_FreeValue(ctx, global);

  char *bundle = take(ctx, length);
  if (!bundle) __builtin_trap();
  JSValue result = JS_Eval(ctx, bundle, length, "box.js", JS_EVAL_TYPE_GLOBAL);
  js_free(ctx, bundle);
  finish_turn(result);
  return !JS_IsUndefined(listener);
}

enum { CONNECTED, DATA, CLOSED, TIMER, STOP };

// Hands the listener one event. `number` is its connection, timer or time, and
// `length` what the program has for it, or -1.
EXPORT(deliver)(int kind, double number, int32_t length) {
  static const char *const types[] = {"connected", "data", "closed", "timer",
                                      "stop"};
  JSContext *ctx = context;
  JSValue event = JS_NewObject(ctx);
  const char *name = kind == TIMER  ? "timer"
                     : kind == STOP ? "withinMs"
                                    : "connection";
  JS_DefinePropertyValueStr(ctx, event, "type", JS_NewString(ctx, types[kind]),
                            JS_PROP_C_W_E);
  JS_DefinePropertyValueStr(ctx, event, name, JS_NewNumber(ctx, number),
                            JS_PROP_C_W_E);
  if (length >= 0)
    JS_DefinePropertyValueStr(
        ctx, event,
        kind == DATA     ? "bytes"
        : kind == CLOSED ? "error"
                         : "address",
        kind == DATA ? take_bytes(ctx, length) : take_text(ctx, length),
        JS_PROP_C_W_E);
  JSValue result = JS_Call(ctx, listener, JS_UNDEFINED, 1, (JSValueConst *)&event);
  JS_FreeValue(ctx, event);
  finish_turn(result);
}
