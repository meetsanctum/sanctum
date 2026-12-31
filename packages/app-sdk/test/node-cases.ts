import { Buffer } from "node:buffer";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  sign,
  timingSafeEqual,
  verify,
} from "node:crypto";

// What libraries ask of Node's crypto and Buffer, for comparing what a box's
// bundle gets for them with Node's own. It runs in both.

const hex = (text: string) => Buffer.from(text, "hex");
const run = (from: number, length: number) =>
  Buffer.from(Array.from({ length }, (_, at) => from + at));

// The same bytes everywhere, any of them, by xorshift.
let state = 0x9e3779b9;
function some(length: number) {
  const bytes = Buffer.alloc(length);
  for (let at = 0; at < length; at += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    bytes[at] = state & 255;
  }
  return bytes;
}

/** What it answers, or that it throws: the words are each one's own. */
function tried(work: () => unknown) {
  try {
    const answer = work();
    return answer instanceof Uint8Array
      ? Buffer.from(answer).toString("hex")
      : String(answer);
  } catch {
    return "throws";
  }
}

const flipped = (bytes: Uint8Array, bit: number) => {
  const copy = Buffer.from(bytes);
  copy[bit >> 3]! ^= 1 << (bit & 7);
  return copy;
};

const heads = {
  x25519: ["302e020100300506032b656e04220420", "302a300506032b656e032100"],
  ed25519: ["302e020100300506032b657004220420", "302a300506032b6570032100"],
} as const;
type Curve = keyof typeof heads;
const secretKey = (curve: Curve, bytes: Uint8Array) =>
  createPrivateKey({
    key: Buffer.concat([hex(heads[curve][0]), bytes]),
    format: "der",
    type: "pkcs8",
  });
const publicKey = (curve: Curve, bytes: Uint8Array) =>
  createPublicKey({
    key: Buffer.concat([hex(heads[curve][1]), bytes]),
    format: "der",
    type: "spki",
  });

type Key = Uint8Array;
function seal(key: Key, nonce: Key, extra: Key, text: Key) {
  const cipher = createCipheriv("chacha20-poly1305", key, nonce, {
    authTagLength: 16,
  });
  cipher.setAAD(extra, { plaintextLength: text.length });
  // Node, unlike a box, also takes it in parts.
  const sealed = Buffer.concat([cipher.update(text), cipher.final()]);
  return Buffer.concat([sealed, cipher.getAuthTag()]);
}
function open(key: Key, nonce: Key, extra: Key, sealed: Key) {
  const text = sealed.subarray(0, -16);
  const cipher = createDecipheriv("chacha20-poly1305", key, nonce, {
    authTagLength: 16,
  });
  cipher.setAAD(extra, { plaintextLength: text.length });
  cipher.setAuthTag(sealed.subarray(-16));
  return Buffer.concat([cipher.update(text), cipher.final()]);
}

/** RFC 5869's first three tests: what goes in, then the key. */
const hkdfs: [Buffer, Buffer, Buffer, number, string][] = [
  [
    Buffer.from(Array.from({ length: 22 }, () => 11)),
    run(0, 13),
    run(0xf0, 10),
    42,
    "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865",
  ],
  [
    run(0, 80),
    run(0x60, 80),
    run(0xb0, 80),
    82,
    "b11e398dc80327a1c8e7f78c596a49344f012eda2d4efad8a050cc4c19afa97c59045a99cac7827271cb41c65e590e09da3275600c2f09b8367793a9aca3db71cc30c58179ec3e87c14c01d5c1f3434f1d87",
  ],
  [
    Buffer.from(Array.from({ length: 22 }, () => 11)),
    Buffer.alloc(0),
    Buffer.alloc(0),
    42,
    "8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8",
  ],
];

/** Every case's name and answer, one after another. */
export function* answers(): Generator<string> {
  for (const [secret, salt, info, length, key] of hkdfs) {
    const made = hkdfSync("sha256", secret, salt, info, length);
    yield `RFC 5869 ${Buffer.from(made).toString("hex") === key}`;
  }

  for (const size of [0, 1, 55, 56, 64, 111, 112, 128, 129, 1_000, 70_000]) {
    for (const name of ["sha256", "sha512"] as const) {
      const [bytes, key, salt] = [some(size), some(size % 200), some(32)];
      const digest = createHash(name).update(bytes).digest();
      yield `${name} ${size} ${digest.toString("hex")}`;
      const parts = createHash(name).update("Zürich").update(bytes);
      yield `${name} ${size} ${parts.digest("base64")}`;
      const long = hkdfSync(name, bytes, key, salt, 1 + (size % 300));
      yield `hkdf ${name} ${size} ${Buffer.from(long).toString("hex")}`;
    }
  }
  yield `hkdf ${tried(() => hkdfSync("sha256", run(0, 1), run(0, 1), run(0, 1), 255 * 32 + 1))}`;

  for (let n = 0; n < 12; n += 1) {
    const [secret, theirs] = [some(32), some(32)];
    const shared = diffieHellman({
      privateKey: secretKey("x25519", secret),
      publicKey: publicKey("x25519", theirs),
    });
    yield `x25519 ${shared.toString("hex")}`;
  }
  for (const low of ["00", "01", "ec", "ed", "ee"]) {
    // 0, 1, and p - 1, p and p + 1, whose shared secret is 0 for any key.
    const rest = low < "02" ? "00".repeat(31) : `${"ff".repeat(30)}7f`;
    yield `x25519 low ${tried(() =>
      diffieHellman({
        privateKey: secretKey("x25519", some(32)),
        publicKey: publicKey("x25519", hex(low + rest)),
      }),
    )}`;
  }

  const order =
    0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3edn;
  // RFC 8032's first test key.
  const [secret, theirs] = [
    "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
    "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
  ].map(hex) as [Buffer, Buffer];
  for (const size of [0, 1, 32, 1_000]) {
    const key = secretKey("ed25519", secret);
    const text = some(size);
    const signature = sign(null, text, key);
    yield `ed25519 ${size} ${signature.toString("hex")}`;
    // Its own second half plus the order, which some take for as good.
    let half = 0n;
    for (const byte of [...signature.subarray(32)].reverse()) {
      half = (half << 8n) | BigInt(byte);
    }
    half += order;
    const again = Buffer.from(signature);
    for (let at = 32; at < 64; at += 1, half >>= 8n) {
      again[at] = Number(half & 255n);
    }
    const from = publicKey("ed25519", theirs);
    for (const one of [signature, again, signature.subarray(1)]) {
      yield `ed25519 ${size} ${one.length} ${verify(null, text, from, one)}`;
    }
  }

  for (const curve of ["x25519", "ed25519"] as const) {
    const pair = generateKeyPairSync(curve as "ed25519");
    const pub = pair.publicKey.export({ format: "der", type: "spki" });
    const secret = pair.privateKey.export({ format: "der", type: "pkcs8" });
    yield `${curve} ${pub.length} ${pub.subarray(0, -32).toString("hex")}`;
    yield `${curve} ${secret.length} ${secret.subarray(0, -32).toString("hex")}`;
    if (curve === "ed25519") {
      const text = some(40);
      const key = publicKey(curve, pub.subarray(-32));
      const signature = sign(null, text, pair.privateKey);
      yield `signed ${verify(null, text, key, signature)}`;
      yield `changed ${verify(null, flipped(text, 9), key, signature)}`;
      for (const bit of [0, 255, 256, 511]) {
        const changed = flipped(signature, bit);
        yield `changed ${bit} ${verify(null, text, key, changed)}`;
      }
    } else {
      const other = generateKeyPairSync("x25519");
      const [ours, theirs] = [
        diffieHellman({
          privateKey: pair.privateKey as never,
          publicKey: other.publicKey,
        }),
        diffieHellman({
          privateKey: other.privateKey,
          publicKey: pair.publicKey as never,
        }),
      ];
      yield `agreed ${timingSafeEqual(ours, theirs)}`;
    }
  }
  yield `keys ${tried(() => publicKey("x25519", some(31)))}`;
  yield `keys ${tried(() => secretKey("ed25519", some(31)))}`;

  for (const size of [0, 1, 16, 63, 64, 65, 1_024, 40_000]) {
    const [key, nonce, extra] = [some(32), some(12), some(size % 50)];
    const text = some(size);
    const sealed = seal(key, nonce, extra, text);
    yield `seal ${size} ${sealed.toString("hex").slice(0, 200)} ${sealed.toString("hex").slice(-64)}`;
    yield `open ${size} ${open(key, nonce, extra, sealed).equals(text)}`;
    const bits = 8 * sealed.length;
    for (const bit of [0, bits >> 1, bits - 128, bits - 1]) {
      const changed = flipped(sealed, bit);
      yield `open ${size} ${bit} ${tried(() => open(key, nonce, extra, changed))}`;
    }
    yield `open ${size} ${tried(() => open(key, nonce, some(5), sealed))}`;
    yield `open ${size} ${tried(() => open(key, flipped(nonce, 3), extra, sealed))}`;
  }
  yield `seal ${tried(() => seal(some(31), some(12), some(0), some(4)))}`;
  yield `open ${tried(() => open(some(32), some(12), some(0), some(9)))}`;

  yield* buffers();
}

function* buffers(): Generator<string> {
  // Longer than the parts its text is made in.
  for (const encoding of ["latin1", "utf16le"] as const) {
    const text = some(20_002).toString(encoding);
    yield `long ${encoding} ${text.length} ${createHash("sha256").update(text).digest("hex")}`;
  }
  for (let size = 0; size < 40; size += 1) {
    const bytes = some(size);
    for (const encoding of [
      "hex",
      "base64",
      "ascii",
      "latin1",
      "binary",
      "utf16le",
      "ucs2",
      "utf8",
    ] as const) {
      const text = bytes.toString(encoding);
      yield `${encoding} ${size} ${JSON.stringify(text)}`;
      if (encoding === "utf8") continue;
      yield `${encoding} ${size} ${Buffer.from(text, encoding).toString("hex")}`;
    }
    const [from, to] = [size % 7, size % 11];
    yield `part ${size} ${bytes.toString("latin1", from, to) === bytes.subarray(from, to).toString("latin1")}`;
    const shared = bytes.slice(from, to);
    if (shared.length > 0) shared[0] = 7;
    const room = Buffer.alloc(6);
    const copied = bytes.copy(room, size % 5, from, size - (size % 3));
    yield `copy ${size} ${copied} ${room.toString("hex")}`;
    yield `concat ${size} ${Buffer.concat([bytes, shared, room], size).toString("hex")}`;
    yield `slice ${size} ${bytes.toString("hex")} ${bytes.indexOf(7)} ${bytes.equals(room)}`;
  }

  const bytes = some(16);
  for (const at of [0, 3, 8, 9, 12, 13, 14, 15, 16]) {
    yield [
      `read ${at}`,
      tried(() => bytes.readUInt8(at)),
      tried(() => bytes.readUInt16LE(at)),
      tried(() => bytes.readUInt16BE(at)),
      tried(() => bytes.readUInt32LE(at)),
      tried(() => bytes.readUInt32BE(at)),
      tried(() => bytes.readBigUInt64LE(at)),
      tried(() => bytes.readBigUInt64BE(at)),
      tried(() => bytes.readFloatLE(at)),
      tried(() => bytes.readFloatBE(at)),
      tried(() => bytes.readDoubleLE(at)),
      tried(() => bytes.readDoubleBE(at)),
      tried(() => bytes.readInt8(at)),
      tried(() => bytes.readInt16LE(at)),
      tried(() => bytes.readInt16BE(at)),
      tried(() => bytes.readInt32LE(at)),
      tried(() => bytes.readInt32BE(at)),
      tried(() => bytes.readBigInt64LE(at)),
      tried(() => bytes.readBigInt64BE(at)),
      ...[1, 3, 6].flatMap((size) => [
        tried(() => bytes.readUIntLE(at, size)),
        tried(() => bytes.readUIntBE(at, size)),
      ]),
    ].join(" ");
  }
  const signed = [
    ["Int8", 8],
    ["Int16LE", 16],
    ["Int16BE", 16],
    ["Int32LE", 32],
    ["Int32BE", 32],
  ] as const;
  const bigSigned = ["BigInt64LE", "BigInt64BE"] as const;
  // The lowest and the highest that fit, and those next to them that don't.
  const writes: ((to: Buffer) => number)[] = [
    ...signed.flatMap(([kind, bits]) =>
      [-1, 0].flatMap((off) => [
        (to: Buffer) => to[`write${kind}`](-(2 ** (bits - 1)) + off, 1),
        (to: Buffer) => to[`write${kind}`](2 ** (bits - 1) + off, 1),
      ]),
    ),
    ...bigSigned.flatMap((kind) =>
      [-1n, 0n].flatMap((off) => [
        (to: Buffer) => to[`write${kind}`](-(2n ** 63n) + off, 1),
        (to: Buffer) => to[`write${kind}`](2n ** 63n + off, 1),
      ]),
    ),
    (to) => to.writeUInt8(200, 15),
    (to) => to.writeUInt8(256),
    (to) => to.writeUInt8(-1),
    (to) => to.writeUInt16LE(0xabcd, 1),
    (to) => to.writeUInt16BE(0xabcd, 14),
    (to) => to.writeUInt16BE(0xabcd, 15),
    (to) => to.writeUInt16BE(0x10000),
    (to) => to.writeUInt32LE(0xfedcba98, 3),
    (to) => to.writeUInt32BE(0xfedcba98),
    (to) => to.writeUInt32BE(2 ** 32),
    (to) => to.writeBigUInt64LE(0xfedcba9876543210n, 4),
    (to) => to.writeBigUInt64BE(0xfedcba9876543210n, 8),
    (to) => to.writeBigUInt64LE(1n << 64n),
    (to) => to.writeFloatLE(0.1, 2),
    (to) => to.writeFloatBE(-1e30, 12),
    (to) => to.writeDoubleLE(Math.PI, 8),
    (to) => to.writeDoubleBE(-0, 9),
    (to) => to.writeInt8(-128, 3),
    (to) => to.writeInt8(128),
    (to) => to.writeInt16LE(-2, 1),
    (to) => to.writeInt32BE(-(2 ** 31), 12),
    (to) => to.writeInt32BE(2 ** 31),
    (to) => to.writeBigInt64BE(-2n, 8),
    (to) => to.writeUIntLE(0x123456, 2, 3),
    (to) => to.writeUIntBE(0x123456789abc, 10, 6),
    (to) => to.writeUIntBE(0x1000000, 0, 3),
    (to) => to.writeUIntBE(1, 14, 3),
    (to) => to.write("Zürich"),
    (to) => to.write("8°C", 12),
    (to) => to.write("abcd", 3, "hex"),
  ];
  for (const [n, write] of writes.entries()) {
    // Not zeros, so that a refused write that left some shows.
    const to = Buffer.alloc(16, 0x5a);
    const wrote = tried(() => write(to));
    yield `write ${n} ${wrote} ${to.toString("hex")}`;
  }

  const text = Buffer.from("a sound of sounds\r\n\r\nand");
  for (const wanted of ["sound", "\r\n\r\n", "", "sounds of", "and", 0x6f]) {
    for (const from of [undefined, 0, 3, 20, 24, 99, -3, -99]) {
      yield `find ${JSON.stringify(wanted)} ${from} ${text.indexOf(wanted, from)} ${text.includes(wanted, from)}`;
    }
  }
  yield `find ${text.indexOf(Buffer.from("sounds"))} ${text.indexOf(Buffer.from("soundz"))}`;
  yield `fill ${Buffer.alloc(3, 7).toString("hex")} ${Buffer.alloc(5).fill(300, 1, 3).toString("hex")}`;
  yield `turned ${Buffer.from("010203040506", "hex").swap16().toString("hex")} ${tried(() => Buffer.alloc(3).swap16())}`;

  const mark = Buffer.from("efbbbf41", "hex");
  const broken = Buffer.from("41ff42", "hex");
  for (const options of [{}, { ignoreBOM: true }, { fatal: true }]) {
    const decoder = new TextDecoder("utf-8", options);
    for (const bytes of [mark, broken, some(0)]) {
      yield `decode ${JSON.stringify(options)} ${JSON.stringify(tried(() => decoder.decode(bytes)))}`;
    }
  }
  yield `decode ${new TextDecoder().decode()} ${tried(() => new TextDecoder("no-such"))}`;
}
