import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { renderChimeWav } from "../sounds/wav.js";
import { readChime, wavSound } from "../src/speech/chimes.js";

// A smart speaker's chimes are Cuelume's press theme success and error cues,
// made as loud as Piper's words by sounds/render.mjs from Cuelume 0.2.10:
// rendering them again changes these files only with Cuelume or the script.

const file = (chime: string) =>
  readFileSync(new URL(`../sounds/${chime}.wav`, import.meta.url));
const sha256 = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

function expectChimeLevels({ rate, samples }: ReturnType<typeof wavSound>) {
  const width = Math.round(rate * 0.3);
  let loudest = 0;
  for (let start = 0; start + width <= samples.length; start += 100) {
    let sum = 0;
    for (let i = start; i < start + width; i++) sum += samples[i]! ** 2;
    loudest = Math.max(loudest, Math.sqrt(sum / width));
  }
  const peak = samples.reduce(
    (most, sample) => Math.max(most, Math.abs(sample)),
    0,
  );
  // Piper's replies measure -14 to -16 dBFS over their loudest 0.3 s.
  expect(20 * Math.log10(loudest / 32_768)).toBeCloseTo(-15, 0);
  expect(20 * Math.log10(peak / 32_768)).toBeLessThan(-2);
}

describe("smart speakers' chimes", () => {
  it("are Cuelume's press success and error cues as rendered", () => {
    expect(sha256(file("success"))).toBe(
      "04ee5eaad54db825a1706ca4ac70bd317429d3ef76e392c1b20e1f1d45ebca39",
    );
    expect(sha256(file("error"))).toBe(
      "8098b1eaafd52edf84e17ce5f8c58dec859732823edcced2af14d0773ea5c850",
    );
  });

  it.each([
    ["success", 48_000, 1.52],
    ["error", 22_050, 0.59],
  ] as const)("reads %s as %i Hz, 16-bit mono", (chime, rate, seconds) => {
    const sound = readChime(chime);
    // The success chime plays on its own at the speaker's own rate; the
    // error chime goes before words, at the rate Piper speaks at.
    expect(sound.rate).toBe(rate);
    expect(sound.samples.length / rate).toBeCloseTo(seconds, 2);
  });

  it.each(["success", "error"] as const)(
    "plays %s as loud as Piper's words, short of clipping",
    (chime) => {
      expectChimeLevels(readChime(chime));
    },
  );

  it.each([
    ["success", 48_000],
    ["error", 22_050],
  ] as const)(
    "renders %s as %i Hz, as loud as Piper's words, short of clipping",
    (chime, rate) => {
      // The second half is louder and determines the gain.
      const sound = Float32Array.from({ length: rate }, (_, i) => {
        const amplitude = i < rate / 2 ? 0.015 : 0.05;
        return amplitude * Math.sin((2 * Math.PI * 440 * i) / rate);
      });
      const rendered = wavSound(renderChimeWav(chime, sound).wav);
      expect(rendered.rate).toBe(rate);
      expectChimeLevels(rendered);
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
