import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readChime, wavSound } from "../src/speech/chimes.js";

// A smart speaker's chimes are Cuelume's press theme success and error cues,
// 30% louder, as sounds/render.mjs renders them from Cuelume 0.2.10:
// rendering them again changes these files only with Cuelume or the script.

const file = (chime: string) =>
  readFileSync(new URL(`../sounds/${chime}.wav`, import.meta.url));
const sha256 = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

describe("smart speakers' chimes", () => {
  it("are Cuelume's press success and error cues as rendered", () => {
    expect(sha256(file("success"))).toBe(
      "dbfd1d76f386525f414a419544181f7c9fa5537b5eee693ad458ccd16fec0763",
    );
    expect(sha256(file("error"))).toBe(
      "1c169fddcb981d3c0f065eefca5d11fa01743f02505d39b844f888d0f2617e14",
    );
  });

  it.each([
    ["success", 1.52],
    ["error", 0.59],
  ] as const)(
    "reads %s as 22,050 Hz, 16-bit mono, 30% above Cuelume's own level",
    (chime, seconds) => {
      const { rate, samples } = readChime(chime);
      expect(rate).toBe(22_050);
      expect(samples.length / rate).toBeCloseTo(seconds, 2);
      const peak = samples.reduce(
        (most, sample) => Math.max(most, Math.abs(sample)),
        0,
      );
      // Cuelume's peaks were 3,651 and 2,589: 30% louder, and still well
      // clear of clipping.
      expect(peak).toBeGreaterThan(3_300);
      expect(peak).toBeLessThan(5_000);
    },
  );

  it("reads only 16-bit mono PCM", () => {
    const stereo = Buffer.from(file("error"));
    stereo.writeUInt16LE(2, 22);
    expect(() => wavSound(stereo)).toThrow("16-bit mono PCM");
    expect(() => wavSound(Buffer.from("not a wave file at all"))).toThrow(
      "Not a WAV file",
    );
  });

  it("rejects a format chunk cut off by the end of the WAV file", () => {
    const truncated = file("error").subarray(0, 35);
    expect(() => wavSound(truncated)).toThrow("Incomplete WAV format chunk");
  });

  it("rejects a WAV format chunk smaller than its required fields", () => {
    const shortFormat = file("error");
    shortFormat.writeUInt32LE(14, 16);
    expect(() => wavSound(shortFormat)).toThrow("Incomplete WAV format chunk");
  });
});
