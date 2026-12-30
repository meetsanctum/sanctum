import { BoxBuffer } from "./box-buffer.js";

/**
 * What a box's bundle gets for the large whole numbers `fast-srp-hap` brings
 * along, as far as it uses them. Those are plain JavaScript, too slow for a
 * box: one power of a pairing takes longer than a turn may. The engine's own
 * take some milliseconds. Neither hides how long a secret power takes; each is
 * made up for one pairing and worth nothing after it.
 */
export class BigInteger {
  readonly #value: bigint;

  constructor(from: BoxBuffer | string | number | bigint, base = 10) {
    if (from instanceof BoxBuffer) {
      this.#value = BigInt(`0x0${from.toString("hex")}`);
    } else if (typeof from === "string" && base === 16) {
      this.#value = BigInt(`0x${from}`);
    } else if (base === 10) {
      this.#value = BigInt(from);
    } else {
      throw new Error(`A box's BigInteger reads no base ${base}`);
    }
  }

  multiply(by: BigInteger) {
    return new BigInteger(this.#value * by.#value);
  }

  add(more: BigInteger) {
    return new BigInteger(this.#value + more.#value);
  }

  subtract(less: BigInteger) {
    return new BigInteger(this.#value - less.#value);
  }

  /** What is left over, never below 0. */
  mod(by: BigInteger) {
    const left = this.#value % by.#value;
    return new BigInteger(left < 0n ? left + by.#value : left);
  }

  /** To the power, modulo `by`: four bits of the power at a time. */
  modPow(power: BigInteger, by: BigInteger) {
    if (power.#value < 0n) throw new RangeError("The power is below 0");
    const modulus = by.#value;
    const powers = [1n % modulus, this.mod(by).#value];
    while (powers.length < 16) {
      powers.push((powers.at(-1)! * powers[1]!) % modulus);
    }
    let whole = powers[0]!;
    for (const digit of power.#value.toString(16)) {
      for (let bit = 0; bit < 4; bit += 1) whole = (whole * whole) % modulus;
      whole = (whole * powers[parseInt(digit, 16)]!) % modulus;
    }
    return new BigInteger(whole);
  }

  compareTo(other: BigInteger) {
    return this.#value < other.#value ? -1 : this.#value > other.#value ? 1 : 0;
  }

  bitLength() {
    return this.#value === 0n ? 0 : this.#value.toString(2).length;
  }

  /** As the library's: in base 16 whole bytes, but for 0. */
  toString(base = 10) {
    const text = this.#value.toString(base);
    const isWhole = base !== 16 || text.length % 2 === 0 || text === "0";
    return isWhole ? text : `0${text}`;
  }

  /**
   * Its bytes: as few as it takes, or `size`, with zeros ahead. As the
   * library's, null where it doesn't fit.
   */
  toBuffer(size: true | number) {
    if (this.#value < 0n) throw new RangeError("The number is below 0");
    const bytes = BoxBuffer.from(this.toString(16), "hex");
    if (size === true || bytes.length === size) return bytes;
    if (bytes.length > size) return null;
    return BoxBuffer.concat([new BoxBuffer(size - bytes.length), bytes]);
  }
}
