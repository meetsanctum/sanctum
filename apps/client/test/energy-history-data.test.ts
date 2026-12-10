import { homeClock } from "@meetsanctum/app-sdk/clock";
import { describe, expect, it } from "vitest";

import {
  energyDays,
  type EnergyReading,
  risesSince,
  rolledUpTo,
  withReading,
} from "../src/energy-history-data";

// What a plug that counts its energy used each day: the hours rolled up,
// then its readings since, a count that drops counting on from its value.

const hour = 3_600_000;
const clock = homeClock({ timeZone: "Europe/Zurich" });
const now = Date.parse("2026-12-08T18:30:00+01:00");
const today = clock.startOfDay(now);

const reading = (at: number, energy: number | null, offline = false) => ({
  at: new Date(at).toISOString(),
  availability: offline ? ("offline" as const) : ("online" as const),
  state: energy === null ? null : { power: 0, energy },
});

// An hour that used `kWh`, known throughout.
const hourOf = (start: number, kWh: number) => ({
  start: new Date(start).toISOString(),
  mean: kWh,
  min: kWh,
  max: kWh,
  seconds: 3600,
});

describe("a plug's rises since the hours rolled up", () => {
  it("counts each rise at the reading that shows it, from what it was at the start", () => {
    const from = today + 17 * hour;
    expect(
      risesSince(
        [
          reading(from - 10 * 60_000, 10),
          reading(from + 5 * 60_000, 10.2),
          reading(from + 20 * 60_000, 10.5),
        ],
        from,
        [],
      ),
    ).toEqual([
      { at: from + 5 * 60_000, kWh: expect.closeTo(0.2, 9) },
      { at: from + 20 * 60_000, kWh: expect.closeTo(0.3, 9) },
    ]);
  });

  it("counts on from a plug that counts again from zero, and over offline", () => {
    const from = today + 17 * hour;
    expect(
      risesSince(
        [
          reading(from, 120),
          reading(from + 60_000, null, true),
          reading(from + 2 * 60_000, 0.25),
        ],
        from,
        [{ energy: 0.4, at: from + 3 * 60_000 }],
      ).map((rise) => rise.kWh),
    ).toEqual([0.25, expect.closeTo(0.15, 9)]);
  });

  it("leaves out what the plug says now while it is what it last read", () => {
    const from = today + 17 * hour;
    expect(
      risesSince([reading(from, 3)], from, [{ energy: 3, at: from + 60_000 }]),
    ).toEqual([]);
  });

  it("keeps live rises across a reset and replaces them with fetched readings", () => {
    const from = today + 17 * hour;
    const live = [
      { energy: 10.5, at: from + 60_000 },
      { energy: 0.25, at: from + 2 * 60_000 },
      { energy: 0.4, at: from + 3 * 60_000 },
    ];
    const states = [reading(from, 10)];
    const before = risesSince(states, from, live);
    expect(before.map((rise) => rise.kWh)).toEqual([
      0.5,
      0.25,
      expect.closeTo(0.15, 9),
    ]);
    expect(
      risesSince(
        [
          ...states,
          ...live.slice(0, 2).map(({ at, energy }) => reading(at, energy)),
        ],
        from,
        live,
      ),
    ).toEqual(before);
  });
});

describe("a plug's count that drops", () => {
  const from = today + 17 * hour;
  const used = (rises: { kWh: number }[]) =>
    rises.reduce((sum, rise) => sum + rise.kWh, 0);

  it("counts on from what it read before when it comes back from near zero", () => {
    expect(
      used(
        risesSince([reading(from - 60_000, 123.4)], from, [
          { energy: 0, at: from + 60_000 },
          { energy: 0.01, at: from + 2 * 60_000 },
          { energy: 123.42, at: from + 3 * 60_000 },
        ]),
      ),
    ).toBeCloseTo(0.03, 9);
  });

  it("leaves out a step back, and its return", () => {
    expect(
      used(
        risesSince(
          [
            reading(from - 60_000, 12.34),
            reading(from + 60_000, 12.33),
            reading(from + 2 * 60_000, 12.34),
            reading(from + 3 * 60_000, 12.35),
          ],
          from,
          [],
        ),
      ),
    ).toBeCloseTo(0.01, 9);
  });

  it("rises no more than a home can draw between two readings", () => {
    expect(
      risesSince(
        [reading(from - 60_000, 12), reading(from + 60_000, 1012)],
        from,
        [],
      ),
    ).toEqual([{ at: from + 60_000, kWh: expect.closeTo(100 / 30, 9) }]);
  });

  it("counts from the last reading before going offline over the start", () => {
    // As the core answers from just before the start: the last reading,
    // then the offline state the start falls in.
    expect(
      risesSince(
        [
          reading(from - 2 * 60_000, 10),
          reading(from - 60_000, 10, true),
          reading(from + 5 * 60_000, 12),
        ],
        from,
        [],
      ),
    ).toEqual([{ at: from + 5 * 60_000, kWh: expect.closeTo(2, 9) }]);
  });
});

describe("a plug's live readings", () => {
  it("preserves recovery from the fetched baseline while compacting", () => {
    const minute = Math.floor(now / 60_000) * 60_000;
    const states = [reading(minute - 60_000, 0.1), reading(minute - 30_000, 0)];
    const full = [0, 0.06, 0.11, 0.12].map((energy, index) => ({
      energy,
      at: minute + index * 15_000,
    }));
    let compact: EnergyReading[] = [];
    for (const reading of full) compact = withReading(compact, reading, states);
    const used = (readings: EnergyReading[]) =>
      risesSince(states, minute, readings).reduce(
        (sum, rise) => sum + rise.kWh,
        0,
      );
    expect(used(full)).toBeCloseTo(0.08, 9);
    expect(used(compact)).toBeCloseTo(used(full), 9);
  });

  it("keeps readings until the counter baseline is known", () => {
    const full = [0, 0.06, 0.11].map((energy, index) => ({
      energy,
      at: now + index * 15_000,
    }));
    let kept: EnergyReading[] = [];
    for (const reading of full) kept = withReading(kept, reading, null);
    expect(kept).toEqual(full);
  });

  it.each([
    [[1, 1.01, 0, 0.01], 0.02],
    [[0.1, 0, 0.06, 0.11], 0.07],
    [[1, 0.99, 1, 1.01], 0.01],
    [[1, 1001, 1001.01, 1001.02], 100 / 240 + 0.02],
  ])("preserves the rises and recovery of %j", (levels, expected) => {
    const minute = Math.floor(now / 60_000) * 60_000;
    let compact: EnergyReading[] = [];
    const full = levels.map((energy, index) => ({
      energy,
      at: minute + index * 15_000,
    }));
    for (const reading of full) compact = withReading(compact, reading);
    const used = (readings: EnergyReading[]) =>
      risesSince([], minute, readings).reduce((sum, rise) => sum + rise.kWh, 0);
    expect(used(full)).toBeCloseTo(expected, 9);
    expect(used(compact)).toBeCloseTo(expected, 9);
    // Another reading must recover from the same accepted level and peak.
    const next = { energy: levels.at(-1)! + 0.01, at: minute + 60_000 };
    expect(used([...compact, next])).toBeCloseTo(used([...full, next]), 9);
  });

  it("keep the first and the latest of each minute", () => {
    const minute = Math.floor(now / 60_000) * 60_000;
    let readings = withReading([], { energy: 1, at: minute });
    for (const second of [10, 20, 30]) {
      readings = withReading(readings, {
        energy: 1 + second / 1000,
        at: minute + second * 1000,
      });
    }
    readings = withReading(readings, { energy: 1.1, at: minute + 60_000 });

    expect(readings).toEqual([
      { energy: 1, at: minute },
      { energy: 1.03, at: minute + 30_000 },
      { energy: 1.1, at: minute + 60_000 },
    ]);
  });
});

describe("a plug's days of energy", () => {
  it("add the hours of each day, the rises since, and nothing known before", () => {
    const yesterday = clock.startOfDay(now, 1);
    const statistics = {
      fields: {
        energy: [
          hourOf(yesterday + 8 * hour, 0.5),
          hourOf(yesterday + 20 * hour, 1),
          hourOf(today + 9 * hour, 0.25),
        ],
      },
    };
    const to = rolledUpTo(statistics)!;
    expect(to).toBe(today + 10 * hour);
    const days = energyDays(
      clock,
      statistics,
      [{ at: today + 12 * hour, kWh: 0.5 }],
      to,
      now,
    );

    expect(days).toHaveLength(7);
    expect(days.map((day) => day.start)).toEqual(
      [6, 5, 4, 3, 2, 1, 0].map((back) => clock.startOfDay(now, back)),
    );
    expect(days.slice(0, 5).map((day) => day.value)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(days[5]!.value).toBeCloseTo(1.5, 9);
    expect(days[6]!.value).toBeCloseTo(0.75, 9);
  });

  it("know today from its readings alone, before an hour has rolled up", () => {
    const days = energyDays(
      clock,
      { fields: {} },
      [{ at: now - hour, kWh: 0.1 }],
      now - 2 * hour,
      now,
    );
    expect(days[6]!.value).toBeCloseTo(0.1, 9);
    expect(days[5]!.value).toBeNull();
    expect(rolledUpTo({ fields: {} })).toBeNull();
  });
});
