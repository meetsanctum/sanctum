import { isDeepStrictEqual as nodes } from "node:util";
import { describe, expect, it } from "vitest";

import type { BoxCalls } from "../src/box-calls.js";
import { isDeepStrictEqual } from "../src/box-node-util.js";

// A URL's parts as plain data, the way a box hands them over.
const parts = (url: URL) => ({
  href: url.href,
  origin: url.origin,
  protocol: url.protocol,
  username: url.username,
  password: url.password,
  host: url.host,
  hostname: url.hostname,
  port: url.port,
  pathname: url.pathname,
  search: url.search,
  hash: url.hash,
});

// The calls the stand-ins make, answered by Node, which they take the place of.
(globalThis as { sanctumBox?: Partial<BoxCalls> }).sanctumBox = {
  encodeUtf8: (text) => new TextEncoder().encode(text),
  decodeUtf8: (bytes) => new TextDecoder().decode(bytes),
  parseUrl: (url, base) =>
    URL.canParse(url, base) ? parts(new URL(url, base)) : null,
};
const { BoxBuffer } = await import("../src/box-buffer.js");
const { BoxURL } = await import("../src/box-web.js");

describe("a box's Buffer", () => {
  it("decodes byte ranges with Node's bounds", () => {
    const bytes = Buffer.from("\x01lamp\0aabbccddeeff\0Zürich");
    const ours = BoxBuffer.from(bytes);
    const ranges = [
      [undefined, undefined],
      [1, 5],
      [6, 18],
      [-3, 5],
      [0, -1],
      [5, 1],
      [0, 100],
      [100, undefined],
      [1.9, 5.9],
      [NaN, NaN],
      [-Infinity, Infinity],
      [2 ** 32, undefined],
      [20, 21],
    ];
    for (const encoding of ["utf8", "hex", "base64", "ascii"] as const) {
      for (const [start, end] of ranges) {
        expect(ours.toString(encoding, start, end)).toBe(
          bytes.toString(encoding, start, end),
        );
      }
    }
  });

  it("leaves bytes unchanged when an integer write is rejected", () => {
    const writes: ((to: InstanceType<typeof BoxBuffer> | Buffer) => number)[] =
      [
        (to) => to.writeUInt8(-1),
        (to) => to.writeUInt8(256),
        (to) => to.writeUInt16LE(-1, 1),
        (to) => to.writeUInt16BE(2 ** 16, 1),
        (to) => to.writeUInt32LE(-1, 1),
        (to) => to.writeUInt32BE(2 ** 32, 1),
        (to) => to.writeBigUInt64LE(-1n, 1),
        (to) => to.writeBigUInt64BE(1n << 64n, 1),
      ];
    for (const write of writes) {
      const bytes = Buffer.from("0123456789abcdef", "hex");
      for (const to of [BoxBuffer.from(bytes), Buffer.from(bytes)]) {
        expect(() => write(to)).toThrow(RangeError);
        expect([...to]).toEqual([...bytes]);
      }
    }
  });

  it.each(["", "a", "ab", "abc", "abcd", "Zürich → 8°C", "\0\x7f"])(
    "writes %j as Node does",
    (text) => {
      const base64 = Buffer.from(text).toString("base64");
      expect(BoxBuffer.from(text).toString("base64")).toBe(base64);
      expect(BoxBuffer.from(base64, "base64").toString()).toBe(text);
      expect(BoxBuffer.byteLength(text)).toBe(Buffer.byteLength(text));
      const twice = BoxBuffer.concat([
        BoxBuffer.from(text),
        BoxBuffer.from(text),
      ]);
      expect(twice.toString()).toBe(text + text);
    },
  );
});

describe("a box's Buffer and encodings", () => {
  it.each(["utf8", "utf-8"])("takes %s as UTF-8", (encoding) => {
    const bytes = BoxBuffer.from("Zürich", encoding);
    expect(bytes.toString(encoding)).toBe("Zürich");
    expect(BoxBuffer.byteLength("Zürich", encoding)).toBe(7);
  });

  it.each([
    ["hex", "000aff"],
    ["hex", "000AFF0"],
    ["hex", "00zz11"],
    ["hex", ""],
    ["base64", "-_-_"],
    ["base64", "+/ +/\n"],
    ["base64", "YWJj=YWJj"],
    ["base64", "Y"],
    ["ascii", "Noise_NN"],
    ["ascii", "Zürich"],
  ] as const)("reads %s %j as Node does", (encoding, text) => {
    const [ours, nodes] = [
      BoxBuffer.from(text, encoding),
      Buffer.from(text, encoding),
    ];
    expect([...ours]).toEqual([...nodes]);
    expect(ours.toString(encoding)).toBe(nodes.toString(encoding));
    expect(BoxBuffer.byteLength(text, encoding)).toBe(nodes.length);
  });

  it.each(["latin1", "ucs2", "base64url"])(
    "refuses %s rather than answer wrong text",
    (encoding) => {
      const refusal = `A box's Buffer has no ${encoding} encoding`;
      expect(() => BoxBuffer.from("ab", encoding)).toThrow(refusal);
      expect(() => BoxBuffer.from("ab").toString(encoding)).toThrow(refusal);
      expect(() => BoxBuffer.byteLength("ab", encoding)).toThrow(refusal);
    },
  );
});

describe("a box's URL", () => {
  it("writes a changed query as Node does", () => {
    const change = (url: URL | InstanceType<typeof BoxURL>) => {
      url.searchParams.set("latitude", "47.4");
      url.searchParams.set("kept", "a b+c&d=e");
      url.searchParams.append("marks", "~!*'()-._ é,");
      url.searchParams.delete("gone");
      return [url.href, url.search, [...url.searchParams]];
    };
    const from = "forecast?gone=1&kept=%C3%A9&latitude=0&latitude=1#top";
    const base = "https://api.open-meteo.com/v1/";
    expect(change(new BoxURL(from, base))).toEqual(change(new URL(from, base)));
  });

  it("refuses what isn't a URL", () => {
    expect(() => new BoxURL("forecast")).toThrow(TypeError);
  });
});

describe("a box's isDeepStrictEqual", () => {
  const bytes = (...values: number[]) => new Uint8Array(values);
  it.each([
    [1, 1],
    [NaN, NaN],
    [0, -0],
    [1, "1"],
    [null, {}],
    [
      { a: 1, b: [2] },
      { b: [2], a: 1 },
    ],
    [{ a: 1 }, { a: 1, b: undefined }],
    [[1, undefined], Object.assign(new Array(2), { 0: 1 })],
    [
      [1, 2],
      [2, 1],
    ],
    [[], {}],
    [new Date(1), new Date(1)],
    [new Date(1), new Date(2)],
    [/a/g, /a/],
    [new Set([{ a: 1 }, 2]), new Set([2, { a: 1 }])],
    [new Map([["a", 1]]), new Map([["a", 2]])],
    [bytes(1, 2), bytes(1, 2)],
    [bytes(1, 2), bytes(1, 3)],
    [Object.create(null), {}],
    [{ [Symbol.for("x")]: 1 }, {}],
  ])("answers as Node does for %o and %o", (a, b) => {
    expect(isDeepStrictEqual(a, b)).toBe(nodes(a, b));
  });
});
