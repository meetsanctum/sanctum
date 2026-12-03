import { afterEach, describe, expect, it, vi } from "vitest";

import {
  amplitudeFor,
  CURVES,
  drawWave,
  ease,
  type WaveFrame,
} from "../src/wave/curves";

// The wave's maths and drawing, without a canvas: a stand-in context and
// shapes that keep their points.

class Shape {
  points: [number, number][] = [];
  moveTo(x: number, y: number) {
    this.points.push([x, y]);
  }
  lineTo(x: number, y: number) {
    this.points.push([x, y]);
  }
}

interface Stroke {
  colour: string;
  alpha: number;
  width: number;
  dx: number;
  dy: number;
  shape: Shape;
}

function fakeContext() {
  const strokes: Stroke[] = [];
  let transform = [0, 0];
  const ctx = {
    strokeStyle: "",
    globalAlpha: 1,
    lineWidth: 1,
    setTransform: (
      _a: number,
      _b: number,
      _c: number,
      _d: number,
      e: number,
      f: number,
    ) => {
      transform = [e, f];
    },
    clearRect: vi.fn(),
    stroke(shape: Shape) {
      strokes.push({
        colour: ctx.strokeStyle,
        alpha: ctx.globalAlpha,
        width: ctx.lineWidth,
        dx: transform[0]!,
        dy: transform[1]!,
        shape,
      });
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, strokes };
}

const colours = { ink: "#ffffff", iris: "#c468f5", sky: "#64d2ff" };
const frame = (over: Partial<WaveFrame> = {}): WaveFrame => ({
  width: 480,
  height: 120,
  ratio: 1,
  amplitude: 0.6,
  phase: 0.4,
  colours,
  fringes: true,
  ...over,
});

afterEach(() => vi.unstubAllGlobals());

describe("amplitudeFor", () => {
  it("swings higher speaking than listening at the same level", () => {
    for (const level of [0, 0.3, 1]) {
      expect(amplitudeFor("speaking", level)).toBeGreaterThan(
        amplitudeFor("listening", level),
      );
    }
  });

  it("keeps a low ripple in silence and ignores levels outside 0 to 1", () => {
    expect(amplitudeFor("listening", 0)).toBeGreaterThan(0);
    expect(amplitudeFor("speaking", 5)).toBe(amplitudeFor("speaking", 1));
    expect(amplitudeFor("speaking", -1)).toBe(amplitudeFor("speaking", 0));
    expect(amplitudeFor("speaking", Number.NaN)).toBe(
      amplitudeFor("speaking", 0),
    );
  });
});

it("eases as far in a 60 Hz frame as in two 120 Hz ones", () => {
  const once = ease(0, 1, 1000 / 60);
  const twice = ease(ease(0, 1, 1000 / 120), 1, 1000 / 120);
  expect(twice).toBeCloseTo(once, 10);
  expect(once).toBeGreaterThan(0);
  expect(once).toBeLessThan(1);
});

describe("drawWave", () => {
  it("strokes every line in Iris, then Sky, then the ink over both", () => {
    vi.stubGlobal("Path2D", Shape);
    const { ctx, strokes } = fakeContext();
    drawWave(ctx, frame({ ratio: 2, width: 960, height: 240 }));

    expect(strokes).toHaveLength(CURVES.length * 3);
    const passes = [
      { colour: colours.iris, dx: -3, dy: -2 },
      { colour: colours.sky, dx: 3, dy: 2 },
      { colour: colours.ink, dx: 0, dy: 0 },
    ];
    passes.forEach((pass, p) => {
      CURVES.forEach((curve, n) => {
        expect(strokes[p * CURVES.length + n]).toMatchObject({
          ...pass,
          alpha: curve.opacity,
          width: curve.width * 2,
        });
      });
    });
    // Each line's shape is worked out once and stroked in all three.
    expect(new Set(strokes.map((s) => s.shape)).size).toBe(CURVES.length);
  });

  it("draws the ink alone without fringes", () => {
    vi.stubGlobal("Path2D", Shape);
    const { ctx, strokes } = fakeContext();
    drawWave(ctx, frame({ fringes: false }));
    expect(strokes).toHaveLength(CURVES.length);
    expect(strokes.every((s) => s.colour === colours.ink && s.dx === 0)).toBe(
      true,
    );
  });

  it("spans the width, flat at both ends and inside the canvas at its highest", () => {
    vi.stubGlobal("Path2D", Shape);
    const { ctx, strokes } = fakeContext();
    drawWave(ctx, frame({ amplitude: amplitudeFor("speaking", 1) }));
    for (const { shape } of strokes) {
      const first = shape.points[0]!;
      const last = shape.points.at(-1)!;
      expect(first[0]).toBe(0);
      expect(last[0]).toBeCloseTo(480, 6);
      expect(Math.abs(first[1] - 60)).toBeLessThan(0.5);
      expect(Math.abs(last[1] - 60)).toBeLessThan(0.5);
      for (const [, y] of shape.points) {
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(120);
      }
    }
  });
});
