import { describe, expect, it } from "vitest";

import { hourlyMeans } from "../src/charts/line";
import { evenScaleOf, scaleFraction, scaleOf } from "../src/charts/scale";

// What the charts work out from what they're given: a line's hourly means
// for a screen reader, and round values for a chart's gridlines.

const minute = 60_000;

describe("a day's line", () => {
  it("is an hour's mean at a time for a screen reader", () => {
    const hour = Date.parse("2026-10-31T10:00:00.000Z");
    expect(
      hourlyMeans([
        [
          { at: hour + 5 * minute, value: 20 },
          { at: hour + 30 * minute, value: 22 },
          { at: hour + 65 * minute, value: 23 },
        ],
      ]),
    ).toEqual([
      { at: hour, value: 21 },
      { at: hour + 60 * minute, value: 23 },
    ]);
  });
});

describe("a chart's gridlines", () => {
  it("are two or three round values within what it shows, with room either side", () => {
    expect(scaleOf(19.8, 22.4)).toEqual({
      lines: [20, 22],
      min: 18.8,
      max: 23.4,
    });
    expect(scaleOf(46, 58).lines).toEqual([50, 55]);
    expect(scaleOf(20.1, 20.4).lines).toEqual([20.5]);
    expect(scaleOf(42, 62).lines).toEqual([50, 60]);
    const flat = scaleOf(21.5, 21.5);
    expect(flat.lines).toEqual([21.5]);
    expect(flat.min).toBeLessThan(21.5);
    expect(flat.max).toBeGreaterThan(21.5);
  });

  it("finds round lux for a light level, however bright", () => {
    expect(scaleOf(0, 1_100).lines).toEqual([0, 500, 1_000]);
    expect(scaleOf(4, 320).lines).toEqual([200]);
    expect(scaleOf(800, 42_000).lines).toEqual([20_000, 40_000]);
  });

  it("keeps the grid small and the bounds usable for large readings", () => {
    expect(scaleOf(0, 1e9).lines).toEqual([0, 5e8, 1e9]);
    const flat = scaleOf(1e16, 1e16);
    expect(flat.lines).toEqual([1e16]);
    expect(flat.min).toBeLessThan(1e16);
    expect(flat.max).toBeGreaterThan(1e16);
    const wide = scaleOf(-Number.MAX_VALUE, Number.MAX_VALUE);
    expect(wide.lines).toEqual([-Number.MAX_VALUE, 0, Number.MAX_VALUE]);
    expect(scaleFraction(wide, 0)).toBe(0.5);
    expect(scaleFraction(wide, Number.MAX_VALUE)).toBe(1);
  });
});

describe("an even chart's gridlines", () => {
  it("are three round values a step apart, around the middle of what it shows", () => {
    expect(evenScaleOf(20.3, 20.7)).toEqual({
      lines: [20, 20.5, 21],
      min: 19.75,
      max: 21.25,
    });
    expect(evenScaleOf(20.2, 22)).toEqual({
      lines: [20, 21, 22],
      min: 19.5,
      max: 22.5,
    });
  });

  it("take a larger step where three of a smaller don't reach", () => {
    expect(evenScaleOf(30, 65).lines).toEqual([20, 40, 60]);
    expect(evenScaleOf(0, 1200).lines).toEqual([0, 500, 1000]);
  });

  it.each([1e16, 1e20])(
    "keeps three distinct gridlines around %s",
    (reading) => {
      const scale = evenScaleOf(reading, reading);
      expect(scale.min).toBeLessThan(reading);
      expect(scale.max).toBeGreaterThan(reading);
      expect(new Set(scale.lines).size).toBe(3);
      expect(scaleFraction(scale, reading)).toBeGreaterThan(0);
      expect(scaleFraction(scale, reading)).toBeLessThan(1);
    },
  );

  it("keeps finite bounds when a three-line scale cannot fit", () => {
    const scale = evenScaleOf(-Number.MAX_VALUE, Number.MAX_VALUE);
    expect(scale).toEqual(scaleOf(-Number.MAX_VALUE, Number.MAX_VALUE));
    expect(scaleFraction(scale, 0)).toBe(0.5);
  });

  it("keep half a step either side, so every such chart has its lines at the same heights", () => {
    for (const [min, max] of [
      [18, 18],
      [17.4, 24.9],
      [-3, 4],
      [40, 60],
    ] as const) {
      const scale = evenScaleOf(min, max);
      const step = scale.lines[1]! - scale.lines[0]!;
      expect(scale.lines).toHaveLength(3);
      expect(scale.lines[2]! - scale.lines[1]!).toBeCloseTo(step);
      expect(scale.lines[0]! - scale.min).toBeCloseTo(step / 2);
      expect(scale.max - scale.lines[2]!).toBeCloseTo(step / 2);
      expect(scale.min).toBeLessThanOrEqual(min);
      expect(scale.max).toBeGreaterThanOrEqual(max);
    }
  });
});
