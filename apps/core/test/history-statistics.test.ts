import { describe, expect, it } from "vitest";

import {
  combine,
  isCounter,
  riseUps,
  rollUps,
  samplesOf,
} from "../src/history/statistics.js";
import { floorTime } from "../src/history/time.js";

// History's roll-ups, weighed by time: a value holds from one change to
// the next.

const minute = 60_000;
const at = (minutes: number) => minutes * minute;

describe("history's roll-ups", () => {
  it("weigh each value by how long it held, the one before carried in", () => {
    // 80 from before the period, 20 from its fourth minute.
    const rollups = rollUps(
      [
        { at: at(-30), value: 80 },
        { at: at(3), value: 20 },
      ],
      at(0),
      at(5),
      5 * minute,
    );

    expect([...rollups]).toEqual([
      [at(0), { mean: (80 * 3 + 20 * 2) / 5, min: 20, max: 80, seconds: 300 }],
    ]);
  });

  it("split a value across the periods it spans, until the end", () => {
    const rollups = rollUps(
      [{ at: at(2), value: 1 }],
      at(0),
      at(15),
      5 * minute,
    );

    expect([...rollups]).toEqual([
      [at(0), { mean: 1, min: 1, max: 1, seconds: 180 }],
      [at(5), { mean: 1, min: 1, max: 1, seconds: 300 }],
      [at(10), { mean: 1, min: 1, max: 1, seconds: 300 }],
    ]);
  });

  it("leave out what was not known, and periods with nothing known", () => {
    const rollups = rollUps(
      [
        { at: at(0), value: 1 },
        { at: at(1), value: null },
        { at: at(9), value: 0 },
      ],
      at(0),
      at(15),
      5 * minute,
    );

    expect([...rollups]).toEqual([
      [at(0), { mean: 1, min: 1, max: 1, seconds: 60 }],
      [at(5), { mean: 0, min: 0, max: 0, seconds: 60 }],
      [at(10), { mean: 0, min: 0, max: 0, seconds: 300 }],
    ]);
  });

  it("make an hour from its 5 minutes, weighed by how long each was known", () => {
    expect(
      combine([
        { mean: 100, min: 100, max: 100, seconds: 300 },
        { mean: 40, min: 20, max: 60, seconds: 100 },
        { mean: 5, min: 5, max: 5, seconds: 0 },
      ]),
    ).toEqual({
      mean: (100 * 300 + 40 * 100) / 400,
      min: 20,
      max: 100,
      seconds: 400,
    });
    expect(combine([])).toBeNull();
  });

  it("read a light's on and its brightness while on, and nothing while it does not answer", () => {
    const samples = samplesOf("light", [
      { at: 0, availability: "online", state: { on: false, brightness: 80 } },
      { at: 1, availability: "online", state: { on: true, brightness: 80 } },
      { at: 2, availability: "offline", state: { on: true, brightness: 80 } },
      { at: 3, availability: "unknown", state: null },
    ]);

    expect(Object.fromEntries(samples)).toEqual({
      on: [
        { at: 0, value: 0 },
        { at: 1, value: 1 },
        { at: 2, value: null },
        { at: 3, value: null },
      ],
      brightness: [
        { at: 0, value: null },
        { at: 1, value: 80 },
        { at: 2, value: null },
        { at: 3, value: null },
      ],
    });
    expect(
      Object.fromEntries(
        samplesOf("switch", [
          { at: 0, availability: "online", state: { on: true } },
        ]),
      ),
    ).toEqual({ on: [{ at: 0, value: 1 }] });
    expect(samplesOf("button", []).size).toBe(0);
  });

  it("read a sensor's value, and nothing while it does not answer", () => {
    expect(
      Object.fromEntries(
        samplesOf("sensor", [
          { at: 0, availability: "online", state: { value: 21.5 } },
          { at: 1, availability: "offline", state: { value: 21.5 } },
          { at: 2, availability: "unknown", state: null },
        ]),
      ),
    ).toEqual({
      value: [
        { at: 0, value: 21.5 },
        { at: 1, value: null },
        { at: 2, value: null },
      ],
    });
  });

  it("start periods on the 5 minutes and the hour", () => {
    const time = Date.parse("2026-10-30T10:47:12Z");

    expect(new Date(floorTime(time, 5 * minute)).toISOString()).toBe(
      "2026-10-30T10:45:00.000Z",
    );
    expect(new Date(floorTime(time, 60 * minute)).toISOString()).toBe(
      "2026-10-30T10:00:00.000Z",
    );
  });
});

describe("a counter's roll-ups", () => {
  // kWh used in a roll-up, from its rate over the time it was known.
  const used = (rollup: { mean: number; seconds: number }) =>
    (rollup.mean * rollup.seconds) / 3600;

  it("are how fast it rose, so the rate over the time known is what it counted", () => {
    const rollups = riseUps(
      [
        { at: at(-2), value: 10 },
        { at: at(1), value: 10.1 },
        { at: at(4), value: 10.25 },
        { at: at(7), value: 10.3 },
      ],
      at(0),
      at(10),
      5 * minute,
    );

    expect(
      [...rollups].map(([start, rollup]) => [start, used(rollup)]),
    ).toEqual([
      [at(0), expect.closeTo(0.25, 9)],
      [at(5), expect.closeTo(0.05, 9)],
    ]);
    expect(rollups.get(at(0))).toMatchObject({ seconds: 300 });
  });

  it("count on from a device that counts again from zero", () => {
    const rollups = riseUps(
      [
        { at: at(-1), value: 120 },
        { at: at(2), value: 0.5 },
        { at: at(3), value: 0.75 },
      ],
      at(0),
      at(5),
      5 * minute,
    );

    expect(used(rollups.get(at(0))!)).toBeCloseTo(0.75, 9);
  });

  it("count on from what it read before when it comes back from near zero", () => {
    const rollups = riseUps(
      [
        { at: at(-1), value: 123.4 },
        { at: at(1), value: 0 },
        { at: at(2), value: 0.01 },
        { at: at(3), value: 123.42 },
      ],
      at(0),
      at(5),
      5 * minute,
    );

    expect(used(rollups.get(at(0))!)).toBeCloseTo(0.03, 9);
  });

  it("leave out a step back, and its return", () => {
    const rollups = riseUps(
      [
        { at: at(-1), value: 12.34 },
        { at: at(1), value: 12.33 },
        { at: at(2), value: 12.34 },
        { at: at(3), value: 12.35 },
      ],
      at(0),
      at(5),
      5 * minute,
    );

    expect(used(rollups.get(at(0))!)).toBeCloseTo(0.01, 9);
  });

  it("rise no more than a home can draw between two readings", () => {
    const rollups = riseUps(
      [
        { at: at(-1), value: 12 },
        { at: at(1), value: 1012 },
      ],
      at(0),
      at(5),
      5 * minute,
    );

    // 100 kW for the 2 minutes since the reading before.
    expect(used(rollups.get(at(0))!)).toBeCloseTo(100 / 30, 9);
  });

  it("count a rise once, in the period of the reading that shows it", () => {
    const samples = [
      { at: at(4), value: 1 },
      { at: at(6), value: 2 },
    ];
    const first = riseUps(samples.slice(0, 1), at(0), at(5), 5 * minute);
    const second = riseUps(samples, at(5), at(10), 5 * minute);

    expect(used(first.get(at(0))!)).toBe(0);
    expect(used(second.get(at(5))!)).toBeCloseTo(1, 9);
  });

  it("go over what was not known to the reading before", () => {
    const rollups = riseUps(
      [
        { at: at(0), value: 3 },
        { at: at(1), value: null },
        { at: at(9), value: 3.5 },
      ],
      at(0),
      at(10),
      5 * minute,
    );

    expect(
      [...rollups].map(([start, rollup]) => [start, used(rollup)]),
    ).toEqual([
      [at(0), 0],
      [at(5), expect.closeTo(0.5, 9)],
    ]);
  });

  it("add up to the hour's use when combined", () => {
    const fives = [
      ...riseUps(
        [
          { at: at(-1), value: 0 },
          { at: at(2), value: 0.1 },
          { at: at(31), value: 0.4 },
          { at: at(58), value: 0.5 },
        ],
        at(0),
        at(60),
        5 * minute,
      ).values(),
    ];

    expect(used(combine(fives)!)).toBeCloseTo(0.5, 9);
  });

  it("are a power meter's energy, never what it draws", () => {
    expect(isCounter("power", "energy")).toBe(true);
    expect(isCounter("power", "power")).toBe(false);
    expect(isCounter("sensor", "value")).toBe(false);
    const samples = samplesOf("power", [
      { at: at(0), availability: "online", state: { power: 42, energy: 3 } },
      { at: at(1), availability: "offline", state: { power: 42, energy: 3 } },
      { at: at(2), availability: "online", state: { power: 0 } },
    ]);
    expect(samples.get("power")).toEqual([
      { at: at(0), value: 42 },
      { at: at(1), value: null },
      { at: at(2), value: 0 },
    ]);
    expect(samples.get("energy")).toEqual([
      { at: at(0), value: 3 },
      { at: at(1), value: null },
      { at: at(2), value: null },
    ]);
  });
});
