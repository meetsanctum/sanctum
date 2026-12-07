import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { HistoryStatistic } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { dayMs } from "../src/device-history-data";
import {
  dayLine,
  heatedSeconds,
  heatingSpans,
  targetSteps,
  weekRange,
  weekRanges,
} from "../src/sensor-history-data";

// The device's own zone, which the expectations here are worked out in.
const clock = homeClock();

// What a sensor's detail charts (sensor-history-data.ts): its day as a line
// through each 5 minutes, broken where nothing was known, and its week as
// each day's lowest and highest.

const minute = 60_000;
const now = Date.parse("2026-10-31T12:00:00.000Z");

const period = (
  start: number,
  mean: number,
  min = mean,
  max = mean,
): HistoryStatistic => ({
  start: new Date(start).toISOString(),
  mean,
  min,
  max,
  seconds: 300,
});
const fields = (value: HistoryStatistic[]) => ({
  fields: { value },
  to: new Date(now).toISOString(),
});

describe("a sensor's day", () => {
  it("is a line through each 5 minutes' mean, to what it reads now", () => {
    const line = dayLine(
      fields([
        period(now - 10 * minute, 21, 20.8, 21.1),
        period(now - 5 * minute, 21.4, 21.2, 21.5),
      ]),
      now,
      21.6,
    );

    expect(line.runs).toEqual([
      [
        { at: now - 7.5 * minute, value: 21 },
        { at: now - 2.5 * minute, value: 21.4 },
        { at: now, value: 21.6 },
      ],
    ]);
    expect([line.min, line.max]).toEqual([20.8, 21.6]);
  });

  it("does not join a live reading across a missing final period", () => {
    expect(
      dayLine(fields([period(now - 10 * minute, 21)]), now, 22).runs,
    ).toEqual([
      [{ at: now - 7.5 * minute, value: 21 }],
      [{ at: now, value: 22 }],
    ]);
  });

  it("joins the latest completed period throughout the current five minutes", () => {
    const later = now + 4 * minute;
    expect(
      dayLine(fields([period(now - 5 * minute, 21)]), later, 22).runs,
    ).toEqual([
      [
        { at: now - 2.5 * minute, value: 21 },
        { at: later, value: 22 },
      ],
    ]);
  });

  it("does not invent gaps for periods not yet requested between refreshes", () => {
    const later = now + 6 * minute;
    const snapshot = {
      ...fields([period(now - 5 * minute, 21)]),
      to: new Date(now + 2 * minute).toISOString(),
    };
    expect(dayLine(snapshot, later, 22).runs).toEqual([
      [
        { at: now - 2.5 * minute, value: 21 },
        { at: later, value: 22 },
      ],
    ]);
  });

  it("breaks where nothing was known, as while the sensor was offline", () => {
    const line = dayLine(
      fields([
        period(now - 60 * minute, 20),
        period(now - 55 * minute, 20.2),
        period(now - 20 * minute, 21),
      ]),
      now,
      null,
    );

    expect(line.runs.map((run) => run.map((each) => each.value))).toEqual([
      [20, 20.2],
      [21],
    ]);
  });

  it("leaves out what is older than a day, and is empty before anything is known", () => {
    const line = dayLine(
      fields([period(now - dayMs - 10 * minute, 30), period(now - minute, 22)]),
      now,
      null,
    );
    expect(line.runs.flat().map((each) => each.value)).toEqual([22]);
    expect(dayLine(null, now, null)).toEqual({
      runs: [],
      min: null,
      max: null,
    });
  });
});

describe("a sensor's week", () => {
  it("is each local day's lowest and highest, today with what it reads now", () => {
    const today = clock.startOfDay(now);
    const yesterday = clock.startOfDay(now, 1);
    const days = weekRanges(
      clock,
      fields([
        period(yesterday + 60 * minute, 20, 18.9, 21),
        period(yesterday + 120 * minute, 22, 21, 23.1),
        period(today + 60 * minute, 21, 20.5, 21.5),
      ]),
      now,
      22,
    );

    expect(days).toHaveLength(7);
    expect(days.at(-1)).toEqual({ start: today, min: 20.5, max: 22 });
    expect(days.at(-2)).toEqual({ start: yesterday, min: 18.9, max: 23.1 });
    expect(days[0]).toEqual({
      start: clock.startOfDay(now, 6),
      min: null,
      max: null,
    });
    expect(weekRange(days)).toEqual({ min: 18.9, max: 23.1 });
    expect(weekRange(weekRanges(clock, null, now, null))).toBeNull();
  });
});

describe("a thermostat's day", () => {
  const heated = (start: number, share: number) =>
    period(start, share, share < 1 ? 0 : 1, share > 0 ? 1 : 0);
  const of = (
    heating: HistoryStatistic[],
    target: HistoryStatistic[] = [],
    through = now,
  ) => ({
    fields: { heating, heatTarget: target },
    to: new Date(through).toISOString(),
  });

  it("heated in spans, late in the first 5 minutes and early out of the last", () => {
    const start = now - 60 * minute;
    const spans = heatingSpans(
      of([
        heated(start, 0.4),
        heated(start + 5 * minute, 1),
        heated(start + 10 * minute, 0.2),
        heated(start + 15 * minute, 0),
        heated(start + 20 * minute, 1),
      ]),
      now,
      false,
    );
    expect(spans).toEqual([
      { from: start + 3 * minute, to: start + 11 * minute },
      { from: start + 20 * minute, to: start + 25 * minute },
    ]);
  });

  it("heats on to now while it heats", () => {
    const start = now - 10 * minute;
    expect(
      heatingSpans(
        of([heated(start, 0), heated(start + 5 * minute, 1)]),
        now,
        true,
      ),
    ).toEqual([{ from: start + 5 * minute, to: now }]);
    // From the end of what was rolled up, when it started since.
    expect(
      heatingSpans(of([heated(start, 0)], [], start + 5 * minute), now, true),
    ).toEqual([{ from: start + 5 * minute, to: now }]);
  });

  it("leaves a gap between the last recorded heat and the live span", () => {
    const snapshot = of([heated(now - 15 * minute, 1)]);
    expect(heatingSpans(snapshot, now + 2 * minute, true)).toEqual([
      { from: now - 15 * minute, to: now - 10 * minute },
      { from: now, to: now + 2 * minute },
    ]);
  });

  it("reads cooling and its target from their own fields", () => {
    const start = now - 10 * minute;
    const snapshot = {
      fields: {
        heating: [heated(start, 1)],
        cooling: [heated(start + 5 * minute, 1)],
        coolTarget: [period(start + 5 * minute, 24, 24, 24)],
      },
      to: new Date(now).toISOString(),
    };
    expect(heatingSpans(snapshot, now, false, "cooling")).toEqual([
      { from: start + 5 * minute, to: now },
    ]);
    expect(heatedSeconds(snapshot, now, "cooling")).toBe(300);
    expect(targetSteps(snapshot, now, 24, "coolTarget")).toEqual([
      [
        { at: start + 5 * minute, value: 24 },
        { at: now, value: 24 },
      ],
    ]);
  });

  it("shades only the time spent heating in a partially known period", () => {
    const snapshot = of([{ ...heated(now - 5 * minute, 1), seconds: 60 }]);
    expect(heatingSpans(snapshot, now, false)).toEqual([
      { from: now - minute, to: now },
    ]);
    expect(heatedSeconds(snapshot, now)).toBe(60);
  });

  it("counts how long it heated", () => {
    const start = now - 60 * minute;
    expect(
      heatedSeconds(
        of([heated(start, 0.5), heated(start + 5 * minute, 1)]),
        now,
      ),
    ).toBe(450);
  });

  it("held each target until the next, broken while it was off", () => {
    const start = now - 30 * minute;
    const steps = targetSteps(
      of(
        [],
        [
          period(start, 20),
          period(start + 5 * minute, 20.6, 20, 21),
          period(start + 10 * minute, 21),
          // Off for 5 minutes, then on again at 19.
          period(start + 20 * minute, 19),
          period(start + 25 * minute, 19),
        ],
      ),
      now,
      19,
    );
    expect(steps).toEqual([
      [
        { at: start, value: 20 },
        // The 5 minutes it changed in ends at the next's.
        { at: start + 5 * minute, value: 21 },
        { at: start + 15 * minute, value: 21 },
      ],
      [
        { at: start + 20 * minute, value: 19 },
        { at: now, value: 19 },
      ],
    ]);
  });

  it("has no target while it is off", () => {
    expect(targetSteps(of([], []), now, null)).toEqual([]);
  });

  it("starts a separate live target after missing completed periods", () => {
    const start = now - 15 * minute;
    const snapshot = of([], [period(start, 20, 19, 21)]);
    expect(targetSteps(snapshot, now + 2 * minute, 22)).toEqual([
      [
        { at: start, value: 20 },
        { at: start + 5 * minute, value: 20 },
      ],
      [
        { at: now, value: 22 },
        { at: now + 2 * minute, value: 22 },
      ],
    ]);
  });

  it("joins the latest target through periods that have not been requested", () => {
    const snapshot = of([], [period(now - 5 * minute, 21)]);
    expect(targetSteps(snapshot, now + 7 * minute, 22)).toEqual([
      [
        { at: now - 5 * minute, value: 21 },
        { at: now, value: 22 },
        { at: now + 7 * minute, value: 22 },
      ],
    ]);
  });
});
