import { expect, it } from "vitest";

import {
  learnIdlePower,
  noIdleDraws,
  sustainedIdlePower,
  type IdleDraws,
} from "../src/devices/idle-power.js";

const minute = 60_000;

it("bounds a fast driver's idle history to one entry per minute of the last hour", () => {
  let draws: IdleDraws = noIdleDraws;
  for (let index = 0; index < 150_000; index++) {
    draws = learnIdlePower(draws, index, index % 2 ? 1.25 : 6.5);
  }
  expect(draws.minutes).toHaveLength(2);
  // Through each whole minute it drew at least the lower of the two.
  expect(draws.minutes.every((each) => each.low === 1.25)).toBe(true);
  for (let index = 3; index < 180; index++) {
    draws = learnIdlePower(draws, index * minute, 2.5);
    expect(draws.minutes.length).toBeLessThanOrEqual(60);
  }
  expect(sustainedIdlePower(draws)).toBe(2.5);
  // Its idling ends; an hour on, none of it is left.
  draws = learnIdlePower(draws, 180 * minute);
  expect(learnIdlePower(draws, 240 * minute).minutes).toEqual([]);
});

it("learns only a draw held through five whole minutes, however rarely it reports", () => {
  let draws = learnIdlePower(noIdleDraws, 0, 6);
  expect(sustainedIdlePower(draws)).toBeUndefined();
  draws = learnIdlePower(draws, 4 * minute + 59_000, 6);
  expect(sustainedIdlePower(draws)).toBeUndefined();
  draws = learnIdlePower(draws, 5 * minute, 6);
  expect(sustainedIdlePower(draws)).toBe(6);
  // A reading of 30 W just before it starts never held a minute.
  draws = learnIdlePower(draws, 29 * minute + 40_000, 30);
  draws = learnIdlePower(draws, 30 * minute + 10_000);
  expect(sustainedIdlePower(draws)).toBe(6);
});

it("counts no minute it only partly idled", () => {
  // Idle from 30 s into a minute, ended 30 s into the sixth.
  let draws = learnIdlePower(noIdleDraws, 30_000, 7);
  draws = learnIdlePower(draws, 5 * minute + 30_000);
  expect(draws.minutes.map((each) => each.minute)).toEqual([1, 2, 3, 4]);
  expect(sustainedIdlePower(draws)).toBeUndefined();
});
