import { box } from "./box-host.js";

// Node's `Buffer`, as far as the SDK, the apps and their libraries use it.

const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function toBase64(bytes: Uint8Array) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 3) {
    const left = bytes.length - at;
    const group =
      (bytes[at]! << 16) | ((bytes[at + 1] ?? 0) << 8) | (bytes[at + 2] ?? 0);
    for (let digit = 0; digit < 4; digit += 1) {
      text += digit <= left ? alphabet[(group >> (18 - 6 * digit)) & 63]! : "=";
    }
  }
  return text;
}

// As Node's: it also takes the alphabet of URLs, and ends at the first "=".
function fromBase64(text: string) {
  const bytes: number[] = [];
  let group = 0;
  let bits = 0;
  for (const character of text) {
    if (character === "=") break;
    const value = alphabet.indexOf(
      character === "-" ? "+" : character === "_" ? "/" : character,
    );
    if (value < 0) continue;
    group = ((group << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((group >> bits) & 255);
    }
  }
  return bytes;
}

export const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

// As Node's: up to the first pair that isn't hex.
function fromHex(text: string) {
  const bytes: number[] = [];
  for (let at = 0; at + 2 <= text.length; at += 2) {
    const pair = text.slice(at, at + 2);
    if (!/^[\da-f]{2}$/i.test(pair)) break;
    bytes.push(parseInt(pair, 16));
  }
  return bytes;
}

const fromLatin1 = (text: string) =>
  Array.from({ length: text.length }, (_, at) => text.charCodeAt(at) & 255);

/**
 * Text of one character for each code, in parts a call can take. A device may
 * send megabytes in one message, all read in one turn: `apply` takes a fifth of
 * the time that spreading the codes does.
 */
function charactersOf(codes: Uint8Array | Uint16Array) {
  let text = "";
  for (let at = 0; at < codes.length; at += 4096) {
    const part = codes.subarray(at, at + 4096) as ArrayLike<number>;
    text += String.fromCharCode.apply(null, part as number[]);
  }
  return text;
}

const utf16: Encoding = {
  read: (text) =>
    new Uint8Array(
      Uint16Array.from({ length: text.length }, (_, at) => text.charCodeAt(at))
        .buffer,
    ),
  // A copy, as a view of 16-bit numbers starts at an even place.
  write: (bytes) => {
    const whole = bytes.slice(0, bytes.length & ~1);
    return charactersOf(new Uint16Array(new Uint8Array(whole).buffer));
  },
};

type Encoding = {
  read: (text: string) => Uint8Array | number[];
  write: (bytes: Uint8Array) => string;
};
const utf8: Encoding = {
  read: (text) => box.encodeUtf8(text),
  write: (bytes) => box.decodeUtf8(bytes),
};
const latin1: Encoding = { read: fromLatin1, write: charactersOf };
const encodings = new Map<unknown, Encoding>([
  [undefined, utf8],
  ["utf8", utf8],
  ["utf-8", utf8],
  ["hex", { read: fromHex, write: toHex }],
  ["base64", { read: fromBase64, write: toBase64 }],
  [
    "ascii",
    {
      read: fromLatin1,
      write: (bytes) =>
        charactersOf(Uint8Array.from(bytes, (byte) => byte & 127)),
    },
  ],
  ["latin1", latin1],
  ["binary", latin1],
  ["utf16le", utf16],
  ["ucs2", utf16],
]);

// Another encoding throws, rather than pass for UTF-8 and answer wrong text.
function encodingOf(name: unknown) {
  const encoding = encodings.get(name);
  if (encoding) return encoding;
  throw new Error(`A box's Buffer has no ${String(name)} encoding`);
}

type Ending = "LE" | "BE";
type Bytes = "UInt8" | "Int8";
type Numbers = `${"UInt" | "Int"}${"16" | "32"}` | "Float" | "Double";
type Read<T> = (offset?: number) => T;
/** Answers where the number ends. */
type Write<T> = (value: T, offset?: number) => number;

export interface BoxBuffer
  extends
    Record<`read${Bytes | `${Numbers}${Ending}`}`, Read<number>>,
    Record<`write${Bytes | `${Numbers}${Ending}`}`, Write<number>>,
    Record<`readBig${"UInt" | "Int"}64${Ending}`, Read<bigint>>,
    Record<`writeBig${"UInt" | "Int"}64${Ending}`, Write<bigint>> {}

export class BoxBuffer extends Uint8Array {
  // Uint8Array's `from` takes other things, so its types are looser here.
  static override from(
    value: any,
    encodingOrOffset?: any,
    length?: number,
  ): BoxBuffer {
    if (typeof value === "string") {
      const bytes = encodingOf(encodingOrOffset).read(value);
      return bytes instanceof Uint8Array
        ? bufferOf(bytes)
        : new BoxBuffer(bytes);
    }
    // As Node's: a view of an ArrayBuffer's part, else a copy.
    return value instanceof ArrayBuffer
      ? new BoxBuffer(value, encodingOrOffset, length)
      : new BoxBuffer(value);
  }

  static alloc(size: number, fill = 0) {
    return new BoxBuffer(size).fill(fill);
  }

  static allocUnsafe(size: number) {
    return new BoxBuffer(size);
  }

  static isBuffer(value: unknown): value is BoxBuffer {
    return value instanceof BoxBuffer;
  }

  static byteLength(text: string, encoding?: string) {
    return encodingOf(encoding).read(text).length;
  }

  static concat(
    list: readonly Uint8Array[],
    size = list.reduce((sum, part) => sum + part.length, 0),
  ) {
    const whole = new BoxBuffer(size);
    let at = 0;
    for (const part of list) {
      whole.set(part.subarray(0, size - at), at);
      at = Math.min(size, at + part.length);
    }
    return whole;
  }

  override toString(encoding?: string, start = 0, end = this.length): string {
    if (start <= 0) start = 0;
    else if (start >= this.length) return "";
    else start = Math.trunc(start) || 0;
    end = end > this.length ? this.length : Math.trunc(end) || 0;
    if (end <= start) return "";
    return encodingOf(encoding).write(this.subarray(start, end));
  }

  /** Writes text and answers its length: where Node's cuts it, this throws. */
  write(text: string, at = 0, encoding?: string) {
    this.set(encodingOf(encoding).read(text), at);
    return BoxBuffer.byteLength(text, encoding);
  }

  /** The same under the name by which `protobufjs` knows Buffers. */
  utf8Write(text: string, at?: number) {
    return this.write(text, at);
  }

  // Uint8Array's own would take text for 0, and find it nowhere.
  override fill(value: number, start?: number, end?: number) {
    if (typeof value !== "number") {
      throw new TypeError("A box's Buffer fills with a number");
    }
    return super.fill(value, start, end);
  }

  override indexOf(value: number | string | Uint8Array, from = 0) {
    if (typeof value === "number") return super.indexOf(value & 255, from);
    const wanted = typeof value === "string" ? box.encodeUtf8(value) : value;
    const first = from < 0 ? Math.max(0, this.length + from) : from;
    if (wanted.length === 0) return Math.min(first, this.length);
    const last = this.length - wanted.length;
    for (let at = super.indexOf(wanted[0]!, first); at >= 0 && at <= last;) {
      if (wanted.every((byte, next) => this[at + next] === byte)) return at;
      at = super.indexOf(wanted[0]!, at + 1);
    }
    return -1;
  }

  override includes(value: number | string | Uint8Array, from?: number) {
    return this.indexOf(value, from) >= 0;
  }

  override lastIndexOf(): never {
    throw new Error("A box's Buffer has no lastIndexOf");
  }

  /** Turns each two bytes around. */
  swap16() {
    // Plainly, as there may be millions of them.
    const { length } = this;
    if (length % 2 !== 0) {
      throw new RangeError("Only pairs of bytes can be turned around");
    }
    for (let at = 0; at < length; at += 2) {
      const first = this[at]!;
      this[at] = this[at + 1]!;
      this[at + 1] = first;
    }
    return this;
  }

  readUIntBE(offset: number, size: number) {
    return this.#place(offset, size).reduce((sum, byte) => sum * 256 + byte, 0);
  }

  readUIntLE(offset: number, size: number) {
    return this.#place(offset, size).reduceRight(
      (sum, byte) => sum * 256 + byte,
      0,
    );
  }

  writeUIntBE(value: number, offset: number, size: number) {
    const place = this.#place(offset, size);
    if (!Number.isInteger(value) || value < 0 || value >= 256 ** size) {
      throw new RangeError(`${value} is no number of ${size} bytes`);
    }
    for (let at = size - 1, left = value; at >= 0; at -= 1) {
      place[at] = left % 256;
      left = Math.floor(left / 256);
    }
    return offset + size;
  }

  writeUIntLE(value: number, offset: number, size: number) {
    const end = this.writeUIntBE(value, offset, size);
    this.#place(offset, size).reverse();
    return end;
  }

  /** The bytes of a number of up to 6, as far as it is whole in JavaScript. */
  #place(offset: number, size: number) {
    if (!(
      size >= 1 &&
      size <= 6 &&
      offset >= 0 &&
      offset + size <= this.length
    )) {
      throw new RangeError(`No ${size} bytes of a number at ${offset}`);
    }
    return new Uint8Array(this.buffer, this.byteOffset + offset, size);
  }

  /** As Node's, a view of the same bytes, unlike Uint8Array's. */
  override slice(start?: number, end?: number) {
    return this.subarray(start, end) as BoxBuffer & Uint8Array<ArrayBuffer>;
  }

  /** Copies as much as there is room for, and answers how much that was. */
  copy(target: Uint8Array, at = 0, start = 0, end = this.length) {
    const part = this.subarray(start, end);
    const fits = part.subarray(0, Math.max(0, target.length - at));
    if (fits.length > 0) target.set(fits, at);
    return fits.length;
  }

  equals(other: Uint8Array) {
    return (
      this.length === other.length &&
      this.every((byte, at) => byte === other[at])
    );
  }
}

/** The same bytes as a Buffer, not a copy. */
export const bufferOf = ({ buffer, byteOffset, byteLength }: Uint8Array) =>
  new BoxBuffer(buffer as ArrayBuffer, byteOffset, byteLength);

// Each kind of number, as a DataView has it: it throws a RangeError past the
// end, as Node does.
const numbers = {
  UInt8: "Uint8",
  Int8: "Int8",
  UInt16: "Uint16",
  Int16: "Int16",
  UInt32: "Uint32",
  Int32: "Int32",
  BigUInt64: "BigUint64",
  BigInt64: "BigInt64",
  Float: "Float32",
  Double: "Float64",
} as const;

for (const [name, kind] of Object.entries(numbers)) {
  const bits = BigInt(/\d+$/.exec(kind)![0]);
  const size = Number(bits) / 8;
  const isSigned = !kind.includes("Uint");
  const lowest = isSigned ? -(2n ** (bits - 1n)) : 0n;
  const highest = 2n ** (isSigned ? bits - 1n : bits) - 1n;
  for (const ending of size === 1 ? [""] : ["LE", "BE"]) {
    const isLittle = ending === "LE";
    const view = ({ buffer, byteOffset, byteLength }: BoxBuffer) =>
      new DataView(buffer, byteOffset, byteLength);
    const get = (from: DataView, at: number) =>
      from[`get${kind}`](at, isLittle);
    Object.assign(BoxBuffer.prototype, {
      [`read${name}${ending}`](this: BoxBuffer, offset = 0) {
        return get(view(this), offset);
      },
      [`write${name}${ending}`](this: BoxBuffer, value: never, offset = 0) {
        // A whole number that doesn't fit throws, as Node's does.
        if (!kind.startsWith("Float") && (value < lowest || value > highest)) {
          throw new RangeError(`${String(value)} is no ${name}`);
        }
        view(this)[`set${kind}`](offset, value, isLittle);
        return offset + size;
      },
    });
  }
}
