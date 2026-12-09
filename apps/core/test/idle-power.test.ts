import { expect, it } from "vitest";

import { learnIdlePower } from "../src/devices/idle-power.js";

it("bounds a fast driver's idle history and keeps each minute's maximum", () => {
  let samples: ReturnType<typeof learnIdlePower> = [];
  const minute = 60_000;
  for (let index = 0; index < 150_000; index++) {
    samples = learnIdlePower(samples, index, index % 2 ? 1.25 : 6.5);
  }
  expect(samples).toHaveLength(3);
  expect(samples.every((each) => each.watts === 6.5)).toBe(true);
  for (let index = 3; index < 180; index++) {
    samples = learnIdlePower(samples, index * minute, 2.5);
    expect(samples.length).toBeLessThanOrEqual(61);
  }
  expect(samples.every((each) => each.watts === 2.5)).toBe(true);
  expect(learnIdlePower(samples, 240 * minute)).toEqual([]);
});
