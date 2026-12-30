import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";

// A test box's calls for encryption, answered by Node's.

// What Node wants ahead of a key's 32 bytes.
const secretHead = { x25519: "6e", ed25519: "70" };
type Curve = keyof typeof secretHead;

const secretKey = (curve: Curve, secret: Uint8Array) => {
  const head = `302e020100300506032b65${secretHead[curve]}04220420`;
  const key = Buffer.concat([Buffer.from(head, "hex"), secret]);
  return createPrivateKey({ key, format: "der", type: "pkcs8" });
};

const publicKey = (curve: Curve, bytes: Uint8Array) => {
  const head = `302a300506032b65${secretHead[curve]}032100`;
  const key = Buffer.concat([Buffer.from(head, "hex"), bytes]);
  return createPublicKey({ key, format: "der", type: "spki" });
};

const publicOf = (key: KeyObject) =>
  createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32);

const cipher = "chacha20-poly1305";
const tagged = { authTagLength: 16 };

export const encryptionCalls = {
  sha512: (bytes: Uint8Array) => ({
    bytes: createHash("sha512").update(bytes).digest(),
  }),
  hmac: (hash: string, key: Uint8Array, bytes: Uint8Array) => ({
    bytes: createHmac(hash, key).update(bytes).digest(),
  }),
  x25519Public: (secret: Uint8Array) => ({
    bytes: publicOf(secretKey("x25519", secret)),
  }),
  x25519: (secret: Uint8Array, theirs: Uint8Array) => ({
    bytes: diffieHellman({
      privateKey: secretKey("x25519", secret),
      publicKey: publicKey("x25519", theirs),
    }),
  }),
  ed25519Public: (seed: Uint8Array) => ({
    bytes: publicOf(secretKey("ed25519", seed)),
  }),
  ed25519Sign: (seed: Uint8Array, bytes: Uint8Array) => ({
    bytes: sign(null, bytes, secretKey("ed25519", seed)),
  }),
  ed25519Verify: (
    key: Uint8Array,
    bytes: Uint8Array,
    signature: Uint8Array,
  ) => ({ value: verify(null, bytes, publicKey("ed25519", key), signature) }),
  seal(
    key: Uint8Array,
    nonce: Uint8Array,
    extra: Uint8Array,
    bytes: Uint8Array,
  ) {
    const sealing = createCipheriv(cipher, key, nonce, tagged);
    sealing.setAAD(extra, { plaintextLength: bytes.length });
    const sealed = [sealing.update(bytes), sealing.final()];
    return { bytes: Buffer.concat([...sealed, sealing.getAuthTag()]) };
  },
  open(
    key: Uint8Array,
    nonce: Uint8Array,
    extra: Uint8Array,
    sealed: Uint8Array,
  ) {
    const length = sealed.length - 16;
    const opening = createDecipheriv(cipher, key, nonce, tagged);
    opening.setAAD(extra, { plaintextLength: length });
    opening.setAuthTag(sealed.subarray(length));
    const bytes = opening.update(sealed.subarray(0, length));
    try {
      opening.final();
    } catch {
      return { value: null };
    }
    return { bytes };
  },
};
