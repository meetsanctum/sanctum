import { describe, expect, it } from "vitest";

import { artworkField, fieldSize } from "../src/artwork-colour";

// The veil's field for a picture: its colours where they sit, each part
// held dark and muted, so White text reads over every part of the glass
// whatever the picture.

const width = 32;
const height = 24;

// A picture `width` by `height`, each pixel the colour `at` gives it.
const picture = (
  at: (x: number, y: number) => [number, number, number, number],
) => {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1)
      pixels.set(at(x, y), (y * width + x) * 4);
  return pixels;
};

const toLinear = (channel: number) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

// OKLCH lightness, chroma and hue, and relative luminance, of the field's
// pixel at (x, y).
function pixel(field: Uint8ClampedArray, x: number, y: number) {
  const at = (y * fieldSize.width + x) * 4;
  const [r, g, b] = [0, 1, 2].map((offset) => toLinear(field[at + offset]!));
  const l = Math.cbrt(
    0.4122214708 * r! + 0.5363325363 * g! + 0.0514459929 * b!,
  );
  const m = Math.cbrt(
    0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!,
  );
  const s = Math.cbrt(
    0.0883024619 * r! + 0.2817188376 * g! + 0.6299787005 * b!,
  );
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    chroma: Math.hypot(A, B),
    hue: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360,
    luminance: 0.2126 * r! + 0.7152 * g! + 0.0722 * b!,
    alpha: field[at + 3],
  };
}

const everyPixel = (field: Uint8ClampedArray) =>
  Array.from({ length: fieldSize.width * fieldSize.height }, (_, index) =>
    pixel(field, index % fieldSize.width, Math.floor(index / fieldSize.width)),
  );

describe("a picture's field on the veil", () => {
  it("is a small opaque picture the veil stretches", () => {
    const field = artworkField(
      picture(() => [40, 90, 160, 255]),
      width,
      height,
    );
    expect(fieldSize).toEqual({ width: 32, height: 24 });
    expect(field).toHaveLength(32 * 24 * 4);
    expect(everyPixel(field!).every((each) => each.alpha === 255)).toBe(true);
  });

  it("is a quiet grey for a white cover, at most as light as the veil allows", () => {
    const field = artworkField(
      picture(() => [255, 255, 255, 255]),
      width,
      height,
    );
    for (const each of everyPixel(field!)) {
      expect(each.lightness).toBeCloseTo(0.45, 2);
      expect(each.chroma).toBeLessThan(0.002);
    }
  });

  it("is a deep colour for a neon one, its strength held", () => {
    const field = artworkField(
      picture(() => [255, 0, 64, 255]),
      width,
      height,
    );
    const middle = pixel(field!, 16, 12);
    expect(middle.lightness).toBeCloseTo(0.45, 2);
    expect(middle.chroma).toBeCloseTo(0.12, 2);
    // Still red.
    expect(middle.hue).toBeGreaterThan(0);
    expect(middle.hue).toBeLessThan(40);
  });

  it("is never darker than the veil allows, for a black one", () => {
    const field = artworkField(
      picture(() => [0, 0, 0, 255]),
      width,
      height,
    );
    expect(pixel(field!, 0, 0).lightness).toBeCloseTo(0.25, 2);
  });

  it("keeps each colour where it sits instead of averaging them to grey", () => {
    // Blue on the left, green on the right: their average would be grey.
    const field = artworkField(
      picture((x) => (x < width / 2 ? [30, 60, 200, 255] : [40, 170, 50, 255])),
      width,
      height,
    );
    const left = pixel(field!, 1, 12);
    const right = pixel(field!, 30, 12);
    expect(left.chroma).toBeGreaterThan(0.08);
    expect(right.chroma).toBeGreaterThan(0.08);
    expect(left.hue).toBeGreaterThan(230);
    expect(left.hue).toBeLessThan(290);
    expect(right.hue).toBeGreaterThan(120);
    expect(right.hue).toBeLessThan(160);
  });

  it("holds every part dark enough for White text at 7:1, whatever the picture", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed % 256;
    };
    const field = artworkField(
      picture(() => [random(), random(), random(), 255]),
      width,
      height,
    );
    for (const each of everyPixel(field!)) {
      expect(each.lightness).toBeLessThan(0.452);
      expect(each.chroma).toBeLessThan(0.122);
      expect(1.05 / (each.luminance + 0.05)).toBeGreaterThan(7);
    }
  });

  it("shows the veil's Carbon where the picture is see-through, and nothing for an empty one", () => {
    const field = artworkField(
      picture((x) => (x < width / 2 ? [255, 255, 255, 0] : [0, 0, 0, 255])),
      width,
      height,
    );
    // Carbon held to the lightest dark the veil allows.
    expect(pixel(field!, 0, 0).lightness).toBeCloseTo(0.27, 1);
    expect(
      artworkField(
        picture(() => [10, 200, 30, 0]),
        width,
        height,
      ),
    ).toBeNull();
  });
});
