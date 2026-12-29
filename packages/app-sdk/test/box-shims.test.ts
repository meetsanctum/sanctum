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
  dateTimeOptions: (locales, options) =>
    new Intl.DateTimeFormat(locales, {
      ...options,
      timeZone: options.timeZone ?? "UTC",
    }).resolvedOptions(),
  formatDateTime: (locales, options, at) => {
    const formatter = new Intl.DateTimeFormat(locales, options);
    return { text: formatter.format(at), parts: formatter.formatToParts(at) };
  },
};
const { BoxBuffer, BoxURL } = await import("../src/box-web.js");
const { dateTimeFormat } = await import("../src/box-intl.js");

describe("a box's date formatter", () => {
  it.each(["UTC", "Europe/Zurich", "America/New_York", "Asia/Kathmandu"])(
    "formats dates and clock changes in %s as Intl does",
    (timeZone) => {
      for (const locale of ["en-US", "de-CH"]) {
        const options: Intl.DateTimeFormatOptions = {
          timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        };
        const formatter = dateTimeFormat(locale, options);
        const native = new Intl.DateTimeFormat(locale, options);
        const format = formatter.format;
        for (const text of ["2026-03-29T01:00:00Z", "2026-10-25T01:00:00Z"]) {
          const at = new Date(text);
          expect(format(at)).toBe(native.format(at));
          expect(formatter.formatToParts(at)).toEqual(native.formatToParts(at));
        }
        expect(formatter.resolvedOptions()).toEqual(native.resolvedOptions());
      }
    },
  );

  it("uses UTC by default and refuses invalid zones and instants", () => {
    const formatter = dateTimeFormat();
    expect(formatter.resolvedOptions().timeZone).toBe("UTC");
    expect(() => formatter.format(NaN)).toThrow(RangeError);
    expect(() => dateTimeFormat("en", { timeZone: "invalid" })).toThrow(
      RangeError,
    );
    const resolved = formatter.resolvedOptions();
    resolved.timeZone = "Europe/Zurich";
    expect(formatter.resolvedOptions().timeZone).toBe("UTC");
  });
});

describe("a box's Buffer", () => {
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

  it.each(["hex", "latin1", "ucs2", "base64url"])(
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
