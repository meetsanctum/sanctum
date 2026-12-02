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
      "f2191c8553a72d87397f7a7e86ee1777135fe4ba3edaa33317addb06b0a11b11",
    );
  });

  it.each([
    ["success", 1.52, 4_700, 4_800],
    ["error", 0.59, 5_400, 5_500],
  ] as const)(
    "reads %s as 22,050 Hz, 16-bit mono, louder than Cuelume's own level",
    (chime, seconds, least, most) => {
      const { rate, samples } = readChime(chime);
      expect(rate).toBe(22_050);
      expect(samples.length / rate).toBeCloseTo(seconds, 2);
      const peak = samples.reduce(
        (most, sample) => Math.max(most, Math.abs(sample)),
        0,
      );
      // Cuelume's peaks were 3,651 and 2,589: success 30% louder, error
      // 2.1 times, and both well clear of clipping.
      expect(peak).toBeGreaterThan(least);
      expect(peak).toBeLessThan(most);
    },
  );

  it("are about as loud as each other over their loudest 0.3 s", () => {
    const loudest = (chime: "success" | "error") => {
      const { rate, samples } = readChime(chime);
      const width = Math.round(rate * 0.3);
      let most = 0;
      for (let start = 0; start + width <= samples.length; start += 100) {
        let sum = 0;
        for (let i = start; i < start + width; i++) sum += samples[i]! ** 2;
        most = Math.max(most, Math.sqrt(sum / width));
      }
      return 20 * Math.log10(most);
    };
    expect(Math.abs(loudest("success") - loudest("error"))).toBeLessThan(0.5);
  });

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
