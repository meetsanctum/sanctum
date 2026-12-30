import { createRequire } from "node:module";
import { SRP } from "fast-srp-hap";
import { describe, expect, it } from "vitest";

import type { BoxCalls } from "../src/box-calls.js";

// The large numbers a box's bundle gets for pairing, beside the ones the
// library brings along.

(globalThis as { sanctumBox?: Partial<BoxCalls> }).sanctumBox = {};
const { BigInteger } = await import("../src/box-big-integer.js");
const { BoxBuffer } = await import("../src/box-buffer.js");
type Numbers = typeof BigInteger;
const theirs = createRequire(import.meta.url)(
  createRequire(import.meta.url).resolve("fast-srp-hap/jsbn/jsbn.js"),
) as Numbers;

const both: [string, Numbers][] = [
  ["the library's", theirs],
  ["a box's", BigInteger],
];

/** RFC 5054's example, in its appendix B. */
const example = {
  k: "7556AA045AEF2CDD07ABAF0F665C3E818913186F",
  x: "94B7555AABE9127CC58CCF4993DB6CF84D16C124",
  a: "60975527035CF2AD1989806F0407210BC81EDC04E2762A56AFD529DDDA2D4393",
  b: "E487CB59D31AC550471E81F00F6928E01DDA08E974A004F49E61F5D105284D20",
  u: "CE38B9593487DA98554ED47D70A7AE5F462EF019",
  v: "7E273DE8696FFC4F4E337D05B4B375BEB0DDE1569E8FA00A9886D8129BADA1F1822223CA1A605B530E379BA4729FDC59F105B4787E5186F5C671085A1447B52A48CF1970B4FB6F8400BBF4CEBFBB168152E08AB5EA53D15C1AFF87B2B9DA6E04E058AD51CC72BFC9033B564E26480D78E955A5E29E7AB245DB2BE315E2099AFB",
  A: "61D5E490F6F1B79547B0704C436F523DD0E560F0C64115BB72557EC44352E8903211C04692272D8B2D1A5358A2CF1B6E0BFCF99F921530EC8E39356179EAE45E42BA92AEACED825171E1E8B9AF6D9C03E1327F44BE087EF06530E69F66615261EEF54073CA11CF5858F0EDFDFE15EFEAB349EF5D76988A3672FAC47B0769447B",
  B: "BD0C61512C692C0CB6D041FA01BB152D4916A1E77AF46AE105393011BAF38964DC46A0670DD125B95A981652236F99D9B681CBF87837EC996C6DA04453728610D0C6DDB58B318885D7D82C7F8DEB75CE7BD4FBAA37089E6F9C6059F388838E7A00030B331EB76840910440B1B27AAEAEEB4012B7D7665238A8E3FB004B117B58",
  S: "B0DC82BABCF30674AE450C0287745E7990A3381F63B387AAF271A10D233861E359B48220F7C4693C9AE12B0A6F67809F0876E2D013800D6C41BB59B6D5979B5C00A172B4A2A5903A0BDCAF8A709585EB2AFAFA8F3499B200210DCC1F10EB33943CD67FC88A2F39A4BE5BEC4EC0A3212DC346D7E474B29EDE8A469FFECA686E5A",
};

describe.each(both)("%s numbers", (_, BigInteger) => {
  it("agree on RFC 5054's secret, from either side", () => {
    const { N, g } = Object.fromEntries(
      (["N", "g"] as const).map((name) => [
        name,
        new BigInteger(SRP.params[1024]![name].toString(16), 16),
      ]),
    ) as { N: InstanceType<Numbers>; g: InstanceType<Numbers> };
    const { k, x, a, b, u, v, A, B } = Object.fromEntries(
      Object.entries(example).map(([name, hex]) => [
        name,
        new BigInteger(hex, 16),
      ]),
    ) as Record<string, InstanceType<Numbers>> as Record<
      keyof typeof example,
      InstanceType<Numbers>
    >;
    const hex = (number: InstanceType<Numbers>) =>
      number.toBuffer(128)!.toString("hex").toUpperCase();
    expect(hex(g.modPow(x, N))).toBe(example.v);
    expect(hex(g.modPow(a, N))).toBe(example.A);
    expect(hex(k.multiply(v).add(g.modPow(b, N)).mod(N))).toBe(example.B);
    const client = B.subtract(k.multiply(g.modPow(x, N)))
      .modPow(a.add(u.multiply(x)), N)
      .mod(N);
    expect(hex(client)).toBe(example.S);
    const server = A.multiply(v.modPow(u, N)).modPow(b, N).mod(N);
    expect(hex(server)).toBe(example.S);
  });
});

it("answers as the library's do", () => {
  const texts = ["0", "1", "2", "ff", "100", "8000", "10001", "f".repeat(65)];
  const answers = both.map(([, BigInteger]) => {
    const numbers = texts.map((text) => new BigInteger(text, 16));
    return numbers.flatMap((one, at) => [
      one.toString(16),
      one.toString(),
      one.bitLength(),
      one.toBuffer(40)?.toString("hex"),
      one.toBuffer(1)?.toString("hex"),
      one.toBuffer(true)?.toString("hex"),
      ...numbers.flatMap((other, next) => [
        Math.sign(one.compareTo(other)),
        one.add(other).toString(16),
        one.multiply(other).toString(16),
        one.subtract(other).toString(),
        // No number is left over from nothing.
        ...(next > 0
          ? [
              one.subtract(other).mod(other).toString(16),
              // The library's own is right for odd moduli above 1.
              /.[1f]$/.test(texts[next]!)
                ? one.modPow(numbers.at(-1 - at)!, other).toString(16)
                : "",
            ]
          : []),
      ]),
    ]);
  });
  expect(answers[1]).toEqual(answers[0]);
});

it("reads bytes, and refuses what the library never asks of it", () => {
  const bytes = BoxBuffer.from("00ff01", "hex");
  expect(new BigInteger(bytes).toString(16)).toBe("ff01");
  expect(new BigInteger(BoxBuffer.alloc(0)).toString()).toBe("0");
  expect(() => new BigInteger("12", 8)).toThrow("reads no base 8");
  const two = new BigInteger(2);
  expect(() => two.modPow(new BigInteger(-1), two)).toThrow("below 0");
  expect(() => new BigInteger(-1).toBuffer(true)).toThrow("below 0");
});
