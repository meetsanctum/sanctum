import { box } from "./box-host.js";
import { BoxBuffer, toHex } from "./box-web.js";

// What a box's bundle gets for "node:crypto": each function as far as the SDK
// and the apps use it. What they don't throws, saying so.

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
  return new BoxBuffer(box.random(size));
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

export function createHash(algorithm: string, ...more: unknown[]) {
  if (algorithm !== "sha256" || more.length > 0) {
    throw new Error(`A box's createHash has only sha256, not ${algorithm}`);
  }
  let whole = "";
  const hash = {
    update(text: string, ...encoding: unknown[]) {
      if (typeof text !== "string" || encoding.length > 0) {
        throw new Error("A box's hash takes only text, as UTF-8");
      }
      whole += text;
      return hash;
    },
    digest(encoding?: string) {
      if (encoding !== "hex") {
        throw new Error(`A box's hash answers in hex, not ${encoding}`);
      }
      return toHex(box.sha256(box.encodeUtf8(whole)));
    },
  };
  return hash;
}
