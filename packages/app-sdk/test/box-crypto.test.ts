import { createHash as nodes, randomBytes as nodesBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";

import type { BoxCalls } from "../src/box-calls.js";

// What the box answers next when asked for random bytes, else Node's.
let drawn: number[][] = [];
beforeEach(() => (drawn = []));

(globalThis as { sanctumBox?: Partial<BoxCalls> }).sanctumBox = {
  encodeUtf8: (text) => new TextEncoder().encode(text),
  sha256: (bytes) => new Uint8Array(nodes("sha256").update(bytes).digest()),
  random: (length) => new Uint8Array(drawn.shift() ?? nodesBytes(length)),
};
const { createHash, randomBytes, randomInt } =
  await import("../src/box-node-crypto.js");

describe("a box's createHash", () => {
  it.each(["", "admin:shelly:geheim", "Zürich → 8°C"])(
    "hashes %j as Node does",
    (text) => {
      expect(createHash("sha256").update(text).digest("hex")).toBe(
        nodes("sha256").update(text).digest("hex"),
      );
    },
  );

  it("takes text in parts", () => {
    expect(createHash("sha256").update("a").update("b").digest("hex")).toBe(
      nodes("sha256").update("ab").digest("hex"),
    );
  });

  it("refuses what it doesn't do, naming it", () => {
    expect(() => createHash("md5")).toThrow("not md5");
    expect(() => createHash("sha256").digest()).toThrow("not undefined");
    expect(() => createHash("sha256").digest("base64")).toThrow("not base64");
    const bytes = new Uint8Array(1) as unknown as string;
    expect(() => createHash("sha256").update(bytes)).toThrow("only text");
    expect(() => createHash("sha256").update("ab", "hex")).toThrow("only text");
  });
});

describe("a box's random numbers", () => {
  it("hands bytes over as a Buffer", () => {
    drawn = [[1, 2, 3, 254]];
    expect(randomBytes(4).toString("hex")).toBe("010203fe");
    expect(() => randomBytes(4, () => {})).toThrow("size only");
  });

  it("draws from the least up to the greater, which it never answers", () => {
    drawn = [
      [0, 0, 0, 0],
      [0, 0, 0, 5],
      [0, 0, 0, 6],
    ];
    expect([randomInt(1, 7), randomInt(1, 7), randomInt(1, 7)]).toEqual([
      1, 6, 1,
    ]);
    for (let n = 0; n < 1_000; n += 1) {
      const number = randomInt(-2, 1);
      expect(number >= -2 && number < 1).toBe(true);
    }
    expect(randomInt(1, 2 ** 31)).toBeGreaterThan(0);
  });

  it("draws again above the last whole multiple of the range", () => {
    // 2^32 is 4 above a multiple of 6.
    drawn = [
      [255, 255, 255, 252],
      [255, 255, 255, 251],
    ];
    expect(randomInt(0, 6)).toBe(5);
  });

  it.each([[7], [2, 2], [3, 2], [0, 1.5], [0, 2 ** 33], [NaN, 2]])(
    "refuses %j",
    (...range) => {
      const [min, max] = range as [number, number];
      expect(() => randomInt(min, max)).toThrow("A box's randomInt takes");
    },
  );
});
