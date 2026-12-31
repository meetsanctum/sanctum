import { BoxBuffer, bufferOf, toHex } from "./box-buffer.js";
import { box } from "./box-host.js";
import { queueMicrotask } from "./box-promises.js";

// What a box's bundle gets for "node:crypto": each function as far as the SDK,
// the apps and their libraries use it. What they don't throws, saying so.

export function randomUUID() {
  const bytes = box.random(16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = toHex(bytes);
  return [8, 12, 16, 20, 32]
    .map((end, index, ends) => hex.slice(ends[index - 1] ?? 0, end))
    .join("-");
}

export function randomBytes(size: number, ...more: unknown[]) {
  if (more.length > 0) throw new Error("A box's randomBytes takes a size only");
  return bufferOf(box.random(size));
}

/** A whole number from `min` up to, but not including, `max`. */
export function randomInt(min: number, max: number, ...more: unknown[]) {
  const range = max - min;
  if (
    more.length > 0 ||
    !Number.isSafeInteger(min) ||
    !Number.isSafeInteger(max) ||
    range <= 0 ||
    range > 2 ** 32
  ) {
    throw new Error(
      "A box's randomInt takes a least and a greater whole number, at most 2^32 apart",
    );
  }
  // Above the last whole multiple of the range, some would come up more often.
  const end = 2 ** 32 - (2 ** 32 % range);
  for (;;) {
    const { buffer, byteOffset } = box.random(4);
    const drawn = new DataView(buffer, byteOffset).getUint32(0);
    if (drawn < end) return min + (drawn % range);
  }
}

type Hash = "sha256" | "sha512";
type Data = string | ArrayBuffer | ArrayBufferView;

const bytesOf = (data: Data): Uint8Array =>
  typeof data === "string"
    ? box.encodeUtf8(data)
    : data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

function hashOf(name: string, what: string, more: unknown[]): Hash {
  if ((name === "sha256" || name === "sha512") && more.length === 0) {
    return name;
  }
  throw new Error(`A box's ${what} has only sha256 and sha512, not ${name}`);
}

export function createHash(algorithm: string, ...more: unknown[]) {
  const name = hashOf(algorithm, "createHash", more);
  const parts: Uint8Array[] = [];
  function digest(): BoxBuffer;
  function digest(encoding: string): string;
  function digest(encoding?: string) {
    const digested = bufferOf(box[name](BoxBuffer.concat(parts)));
    return encoding === undefined ? digested : digested.toString(encoding);
  }
  const hash = {
    update(data: Data, ...encoding: unknown[]) {
      if (encoding.length > 0)
        throw new Error("A box's hash takes no encoding");
      // A copy: the caller may write over its bytes before the digest.
      parts.push(BoxBuffer.from(bytesOf(data)));
      return hash;
    },
    digest,
  };
  return hash;
}

/** RFC 5869, by the box's HMAC. */
export function hkdfSync(
  algorithm: string,
  secret: Data,
  salt: Data,
  info: Data,
  length: number,
) {
  const name = hashOf(algorithm, "hkdf", []);
  const size = name === "sha256" ? 32 : 64;
  if (!Number.isInteger(length) || length < 0 || length > 255 * size) {
    throw new RangeError(`HKDF with ${name} makes no key of ${length} bytes`);
  }
  // An empty salt gives what the standard's, a block of zeros, does.
  const key = box.hmac(name, bytesOf(salt), bytesOf(secret));
  const whole = new Uint8Array(length);
  let block = new Uint8Array(0);
  for (let at = 0, count = 1; at < length; at += size, count += 1) {
    const next = BoxBuffer.concat([
      block,
      bytesOf(info),
      new Uint8Array([count]),
    ]);
    block = new Uint8Array(box.hmac(name, key, next));
    whole.set(block.subarray(0, length - at), at);
  }
  return whole.buffer;
}

export function hkdf(
  algorithm: string,
  secret: Data,
  salt: Data,
  info: Data,
  length: number,
  done: (error: null, key: ArrayBuffer) => void,
) {
  const key = hkdfSync(algorithm, secret, salt, info, length);
  queueMicrotask(() => done(null, key));
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) {
    throw new RangeError("Only bytes of the same length can be compared");
  }
  let difference = 0;
  for (let at = 0; at < a.length; at += 1) difference |= a[at]! ^ b[at]!;
  return difference === 0;
}

const curves = ["x25519", "ed25519"] as const;
type Curve = (typeof curves)[number];

// What an encoded key starts with, ahead of its 32 bytes: RFC 8410's names of
// the curves, 1.3.101.110 and 1.3.101.112, in DER.
const heads = {
  x25519: { spki: "302a300506032b656e032100", pkcs8: "6e" },
  ed25519: { spki: "302a300506032b6570032100", pkcs8: "70" },
};
const headOf = (curve: Curve, type: "spki" | "pkcs8") =>
  type === "spki"
    ? heads[curve].spki
    : `302e020100300506032b65${heads[curve].pkcs8}04220420`;

type Encoded = { key: Uint8Array; format: "der"; type: "spki" | "pkcs8" };

/** Node's `KeyObject`, for a key on one of the two curves. */
class BoxKey {
  readonly #bytes: Uint8Array;

  constructor(
    readonly type: "public" | "private",
    readonly asymmetricKeyType: Curve,
    bytes: Uint8Array,
  ) {
    this.#bytes = bytes;
  }

  /** The key's 32 bytes, where it is one of these. */
  static bytes(key: BoxKey, type: BoxKey["type"], curve: Curve) {
    if (key.type !== type || key.asymmetricKeyType !== curve) {
      throw new Error(`That takes a ${type} key for ${curve}`);
    }
    return key.#bytes;
  }

  export(how: { format: "der"; type: Encoded["type"] }) {
    const type = this.type === "public" ? "spki" : "pkcs8";
    if (how?.format !== "der" || how.type !== type) {
      throw new Error(
        `A box exports a ${this.type} key only as ${type} in DER`,
      );
    }
    const head = BoxBuffer.from(headOf(this.asymmetricKeyType, type), "hex");
    return BoxBuffer.concat([head, this.#bytes]);
  }
}

function keyIn({ key, format, type }: Encoded, as: Encoded["type"]) {
  // Neither error says what the key is.
  if (format !== "der" || type !== as) {
    throw new Error(`A box takes such a key only as ${as} in DER`);
  }
  for (const curve of curves) {
    const head = BoxBuffer.from(headOf(curve, as), "hex");
    if (
      key.length === head.length + 32 &&
      head.equals(key.subarray(0, head.length))
    ) {
      const kind = as === "spki" ? "public" : "private";
      return new BoxKey(kind, curve, new Uint8Array(key.subarray(-32)));
    }
  }
  throw new Error(`That isn't an X25519 or Ed25519 key as ${as} in DER`);
}

export const createPublicKey = (key: Encoded) => keyIn(key, "spki");
export const createPrivateKey = (key: Encoded) => keyIn(key, "pkcs8");

export function generateKeyPairSync(curve: string, ...more: unknown[]) {
  const known = curves.find((one) => one === curve);
  if (!known || more.length > 0) {
    throw new Error(`A box makes keys for x25519 and ed25519, not ${curve}`);
  }
  const secret = box.random(32);
  const own =
    known === "x25519" ? box.x25519Public(secret) : box.ed25519Public(secret);
  return {
    publicKey: new BoxKey("public", known, own),
    privateKey: new BoxKey("private", known, secret),
  };
}

/** Throws, as Node's, where their key would make the secret one all know. */
export const diffieHellman = (keys: {
  privateKey: BoxKey;
  publicKey: BoxKey;
}) =>
  bufferOf(
    box.x25519(
      BoxKey.bytes(keys.privateKey, "private", "x25519"),
      BoxKey.bytes(keys.publicKey, "public", "x25519"),
    ),
  );

function withoutHash(algorithm: null) {
  if (algorithm !== null) throw new Error("A box signs by Ed25519 only");
}

export function sign(algorithm: null, data: Data, key: BoxKey) {
  withoutHash(algorithm);
  const seed = BoxKey.bytes(key, "private", "ed25519");
  return bufferOf(box.ed25519Sign(seed, bytesOf(data)));
}

export function verify(
  algorithm: null,
  data: Data,
  key: BoxKey,
  signature: Uint8Array,
) {
  withoutHash(algorithm);
  const from = BoxKey.bytes(key, "public", "ed25519");
  // A signature is 64 bytes, and Node answers for any other length too.
  return (
    signature.length === 64 && box.ed25519Verify(from, bytesOf(data), signature)
  );
}

/** What a cipher and a decipher share: a message goes through in one part. */
class Sealing {
  protected readonly key: Uint8Array;
  protected readonly nonce: Uint8Array;
  protected extra = new Uint8Array(0);
  protected isDone = false;

  constructor(
    algorithm: string,
    key: Uint8Array,
    nonce: Uint8Array,
    options: { authTagLength: number },
  ) {
    if (algorithm !== "chacha20-poly1305" || options?.authTagLength !== 16) {
      throw new Error(
        `A box's ciphers are chacha20-poly1305 with a tag of 16 bytes, not ${algorithm}`,
      );
    }
    if (key.length !== 32) throw new RangeError("Invalid key length");
    if (nonce.length !== 12)
      throw new TypeError("Invalid initialization vector");
    // Copies: a caller counts its nonce up in place.
    this.key = new Uint8Array(key);
    this.nonce = new Uint8Array(nonce);
  }

  /** Notes that the message has come. */
  protected once() {
    if (this.isDone)
      throw new Error("A box's cipher takes a message in one part");
    this.isDone = true;
  }

  setAAD(extra: Uint8Array, _options?: { plaintextLength: number }) {
    if (this.isDone)
      throw new Error("The message came before what goes with it");
    this.extra = new Uint8Array(extra);
    return this;
  }
}

class Cipher extends Sealing {
  #tag: BoxBuffer | undefined;

  update(bytes: Uint8Array) {
    this.once();
    const sealed = bufferOf(box.seal(this.key, this.nonce, this.extra, bytes));
    this.#tag = sealed.subarray(bytes.length) as BoxBuffer;
    return sealed.subarray(0, bytes.length) as BoxBuffer;
  }

  final() {
    if (!this.isDone) this.update(new Uint8Array(0));
    return new BoxBuffer(0);
  }

  getAuthTag() {
    if (!this.#tag) throw new Error("The tag comes after the message");
    return this.#tag;
  }
}

class Decipher extends Sealing {
  #tag: Uint8Array | undefined;
  #holds = false;

  setAuthTag(tag: Uint8Array) {
    if (tag.length !== 16)
      throw new TypeError("Invalid authentication tag length");
    this.#tag = new Uint8Array(tag);
    return this;
  }

  /**
   * The text, or nothing where the tag doesn't hold: `final` then throws. Node
   * hands out the text before it knows.
   */
  update(bytes: Uint8Array) {
    if (!this.#tag) throw new Error("A box's decipher takes the tag first");
    this.once();
    const sealed = BoxBuffer.concat([bytes, this.#tag]);
    const opened = box.open(this.key, this.nonce, this.extra, sealed);
    this.#holds = opened !== null;
    return bufferOf(opened ?? new Uint8Array(0));
  }

  final() {
    if (!this.isDone && this.#tag) this.update(new Uint8Array(0));
    if (!this.#holds) {
      throw new Error("Unsupported state or unable to authenticate data");
    }
    return new BoxBuffer(0);
  }
}

type Sealed = ConstructorParameters<typeof Sealing>;
export const createCipheriv = (...how: Sealed) => new Cipher(...how);
export const createDecipheriv = (...how: Sealed) => new Decipher(...how);

// What `require("crypto")` and a default import take.
export default { createHash, randomBytes };
