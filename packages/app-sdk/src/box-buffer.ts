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

type Encoding = {
  read: (text: string) => Uint8Array | number[];
  write: (bytes: Uint8Array) => string;
};
const utf8: Encoding = {
  read: (text) => box.encodeUtf8(text),
  write: (bytes) => box.decodeUtf8(bytes),
};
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
        Array.from(bytes, (byte) => String.fromCharCode(byte & 127)).join(""),
    },
  ],
]);

// Another encoding throws, rather than pass for UTF-8 and answer wrong text.
function encodingOf(name: unknown) {
  const encoding = encodings.get(name);
  if (encoding) return encoding;
  throw new Error(`A box's Buffer has no ${String(name)} encoding`);
}

type Ending = "LE" | "BE";
type Numbers = "UInt16" | "UInt32" | "Float" | "Double";
type Read<T> = (offset?: number) => T;
/** Answers where the number ends. */
type Write<T> = (value: T, offset?: number) => number;

export interface BoxBuffer
  extends
    Record<`read${"UInt8" | `${Numbers}${Ending}`}`, Read<number>>,
    Record<`write${"UInt8" | `${Numbers}${Ending}`}`, Write<number>>,
    Record<`readBigUInt64${Ending}`, Read<bigint>>,
    Record<`writeBigUInt64${Ending}`, Write<bigint>> {}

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

  static alloc(size: number, ...more: unknown[]) {
    if (more.length > 0) throw new Error("A box's Buffer.alloc fills with 0");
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
  UInt16: "Uint16",
  UInt32: "Uint32",
  BigUInt64: "BigUint64",
  Float: "Float32",
  Double: "Float64",
} as const;

for (const [name, kind] of Object.entries(numbers)) {
  const size = Number(/\d+$/.exec(kind)![0]) / 8;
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
        const max =
          name === "BigUInt64" ? (1n << 64n) - 1n : 2 ** (size * 8) - 1;
        if (!kind.startsWith("Float") && (value < 0 || value > max)) {
          throw new RangeError(`${String(value)} is no ${name}`);
        }
        view(this)[`set${kind}`](offset, value, isLittle);
        return offset + size;
      },
    });
  }
}
