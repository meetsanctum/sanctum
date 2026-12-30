// The calls for encryption, part of shim.c. The program does the work: here
// the lengths are checked, so that a wrong one is an error in the app.

// The hash is 32 or 64 bytes long, which also says which one it is.
void HOST(sha512)(const uint8_t *bytes, size_t length, uint8_t to[64]);
void HOST(hmac)(size_t size, const uint8_t *key, size_t key_length,
                const uint8_t *bytes, size_t length, uint8_t *to);
void HOST(x25519_public)(const uint8_t secret[32], uint8_t to[32]);
// Whether there is a shared secret.
bool HOST(x25519)(const uint8_t secret[32], const uint8_t theirs[32],
                  uint8_t to[32]);
void HOST(ed25519_public)(const uint8_t seed[32], uint8_t to[32]);
void HOST(ed25519_sign)(const uint8_t seed[32], const uint8_t *bytes,
                        size_t length, uint8_t to[64]);
bool HOST(ed25519_verify)(const uint8_t key[32], const uint8_t *bytes,
                          size_t length, const uint8_t signature[64]);
// Both work in place, on `length` bytes and the tag's 16 after them. `open`
// answers whether the tag holds.
void HOST(seal)(const uint8_t key[32], const uint8_t nonce[12],
                const uint8_t *extra, size_t extra_length, uint8_t *bytes,
                size_t length);
bool HOST(open)(const uint8_t key[32], const uint8_t nonce[12],
                const uint8_t *extra, size_t extra_length, uint8_t *bytes,
                size_t length);

#define TAG 16
// What one call takes of anything but the bytes of a hash, as the program has
// it: SECRET_BYTES in limits.rs.
#define MOST (16 * 1024 * 1024)

// Bytes that have one length.
static const uint8_t *fixed_argument(JSContext *ctx, JSValueConst value,
                                     size_t size, const char *name) {
  size_t length;
  const uint8_t *bytes = bytes_argument(ctx, value, &length);
  if (!bytes) return NULL;
  if (length != size) {
    JS_ThrowRangeError(ctx, "This call takes a %s of %d bytes", name,
                       (int)size);
    return NULL;
  }
  return bytes;
}

static const uint8_t *message_argument(JSContext *ctx, JSValueConst value,
                                       size_t *length) {
  const uint8_t *bytes = bytes_argument(ctx, value, length);
  if (!bytes) return NULL;
  if (*length > MOST) {
    JS_ThrowRangeError(ctx, "This call takes up to 16 MB");
    return NULL;
  }
  return bytes;
}

CALL(sha512) {
  size_t length;
  uint8_t hash[64];
  const uint8_t *bytes = bytes_argument(ctx, arguments[0], &length);
  if (!bytes) return JS_EXCEPTION;
  host_sha512(bytes, length, hash);
  return JS_NewUint8ArrayCopy(ctx, hash, sizeof(hash));
}

CALL(hmac) {
  size_t name_length, key_length, length;
  uint8_t mac[64];
  const char *name = text_argument(ctx, arguments[0], &name_length);
  if (!name) return JS_EXCEPTION;
  size_t size = !strcmp(name, "sha256")   ? 32
                : !strcmp(name, "sha512") ? 64
                                          : 0;
  JS_FreeCString(ctx, name);
  if (!size) return JS_ThrowRangeError(ctx, "This call takes sha256 or sha512");
  const uint8_t *key = message_argument(ctx, arguments[1], &key_length);
  if (!key) return JS_EXCEPTION;
  const uint8_t *bytes = bytes_argument(ctx, arguments[2], &length);
  if (!bytes) return JS_EXCEPTION;
  host_hmac(size, key, key_length, bytes, length, mac);
  return JS_NewUint8ArrayCopy(ctx, mac, size);
}

CALL(x25519Public) {
  uint8_t key[32];
  const uint8_t *secret = fixed_argument(ctx, arguments[0], 32, "secret");
  if (!secret) return JS_EXCEPTION;
  host_x25519_public(secret, key);
  return JS_NewUint8ArrayCopy(ctx, key, sizeof(key));
}

CALL(x25519) {
  uint8_t shared[32];
  const uint8_t *secret = fixed_argument(ctx, arguments[0], 32, "secret");
  if (!secret) return JS_EXCEPTION;
  const uint8_t *theirs = fixed_argument(ctx, arguments[1], 32, "public key");
  if (!theirs) return JS_EXCEPTION;
  if (!host_x25519(secret, theirs, shared))
    return JS_ThrowPlainError(ctx, "This public key gives no shared secret");
  return JS_NewUint8ArrayCopy(ctx, shared, sizeof(shared));
}

CALL(ed25519Public) {
  uint8_t key[32];
  const uint8_t *seed = fixed_argument(ctx, arguments[0], 32, "seed");
  if (!seed) return JS_EXCEPTION;
  host_ed25519_public(seed, key);
  return JS_NewUint8ArrayCopy(ctx, key, sizeof(key));
}

CALL(ed25519Sign) {
  size_t length;
  uint8_t signature[64];
  const uint8_t *seed = fixed_argument(ctx, arguments[0], 32, "seed");
  if (!seed) return JS_EXCEPTION;
  const uint8_t *bytes = message_argument(ctx, arguments[1], &length);
  if (!bytes) return JS_EXCEPTION;
  host_ed25519_sign(seed, bytes, length, signature);
  return JS_NewUint8ArrayCopy(ctx, signature, sizeof(signature));
}

CALL(ed25519Verify) {
  size_t length;
  const uint8_t *key = fixed_argument(ctx, arguments[0], 32, "public key");
  if (!key) return JS_EXCEPTION;
  const uint8_t *bytes = message_argument(ctx, arguments[1], &length);
  if (!bytes) return JS_EXCEPTION;
  const uint8_t *signature =
      fixed_argument(ctx, arguments[2], 64, "signature");
  if (!signature) return JS_EXCEPTION;
  return JS_NewBool(ctx, host_ed25519_verify(key, bytes, length, signature));
}

CALL(seal) {
  size_t extra_length, length;
  const uint8_t *key = fixed_argument(ctx, arguments[0], 32, "key");
  if (!key) return JS_EXCEPTION;
  const uint8_t *nonce = fixed_argument(ctx, arguments[1], 12, "nonce");
  if (!nonce) return JS_EXCEPTION;
  const uint8_t *extra = message_argument(ctx, arguments[2], &extra_length);
  if (!extra) return JS_EXCEPTION;
  const uint8_t *bytes = message_argument(ctx, arguments[3], &length);
  if (!bytes) return JS_EXCEPTION;
  uint8_t *sealed = js_malloc(ctx, length + TAG);
  if (!sealed) return JS_EXCEPTION;
  memcpy(sealed, bytes, length);
  host_seal(key, nonce, extra, extra_length, sealed, length);
  return JS_NewUint8Array(ctx, sealed, length + TAG, resize, NULL, false);
}

CALL(open) {
  size_t extra_length, length;
  const uint8_t *key = fixed_argument(ctx, arguments[0], 32, "key");
  if (!key) return JS_EXCEPTION;
  const uint8_t *nonce = fixed_argument(ctx, arguments[1], 12, "nonce");
  if (!nonce) return JS_EXCEPTION;
  const uint8_t *extra = message_argument(ctx, arguments[2], &extra_length);
  if (!extra) return JS_EXCEPTION;
  const uint8_t *sealed = bytes_argument(ctx, arguments[3], &length);
  if (!sealed) return JS_EXCEPTION;
  if (length < TAG)
    return JS_ThrowRangeError(ctx, "This call takes the tag's 16 bytes too");
  if (length - TAG > MOST)
    return JS_ThrowRangeError(ctx, "This call takes up to 16 MB");
  uint8_t *bytes = js_malloc(ctx, length);
  if (!bytes) return JS_EXCEPTION;
  memcpy(bytes, sealed, length);
  length -= TAG;
  if (!host_open(key, nonce, extra, extra_length, bytes, length)) {
    js_free(ctx, bytes);
    return JS_NULL;
  }
  return JS_NewUint8Array(ctx, bytes, length, resize, NULL, false);
}
