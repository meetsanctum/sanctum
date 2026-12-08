import { homeClock } from "@meetsanctum/app-sdk/clock";
import { describe, expect, it } from "vitest";

import { energyDays, risesSince, rolledUpTo } from "../src/energy-history-data";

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
