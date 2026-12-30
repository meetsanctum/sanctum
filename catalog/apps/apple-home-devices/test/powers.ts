import { createRequire } from "node:module";

// `fast-srp-hap` counts in plain JavaScript, a pairing's powers for some 100 ms
// each. The engine's own numbers make the tests that pair many times over
// 10 times as quick. Both sides of a pairing here take them, as they share the
// library; `box-big-integer.test.ts` in the SDK holds the two against each other.

type BigNumber = {
  mod(by: BigNumber): BigNumber;
  modPow(power: BigNumber, by: BigNumber): BigNumber;
  toString(base: 16): string;
};
const BigNumber = createRequire(import.meta.url)(
  "fast-srp-hap/jsbn/jsbn.js",
) as { new (text: string, base: 16): BigNumber; prototype: BigNumber };

const valueOf = (number: BigNumber) => BigInt(`0x${number.toString(16)}`);
const theirs = BigNumber.prototype.modPow;

function quick(this: BigNumber, power: BigNumber, by: BigNumber) {
  const modulus = valueOf(by);
  let square = valueOf(this.mod(by));
  let whole = 1n;
  for (let left = valueOf(power); left > 0n; left >>= 1n) {
    if (left & 1n) whole = (whole * square) % modulus;
    square = (square * square) % modulus;
  }
  return new BigNumber(whole.toString(16), 16);
}

BigNumber.prototype.modPow = quick;

/** Does it with the library's own, as the app does in a container. */
export async function withTheLibrarysPowers(work: () => Promise<void>) {
  BigNumber.prototype.modPow = theirs;
  try {
    await work();
  } finally {
    BigNumber.prototype.modPow = quick;
  }
}
