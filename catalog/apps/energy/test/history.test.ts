import { expect, it, vi } from "vitest";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { AppContext } from "@meetsanctum/app-sdk";
import { averages, temperatureHistory } from "../src/history.js";
import type { Setup } from "../src/model.js";

it("weights only known seconds, keeping missing or zero coverage separate from a real zero", () => {
  const point = (at: number, mean: number, seconds: number) => ({
    start: new Date(at).toISOString(),
    mean,
    seconds,
  });
  const hour = 3600000;
  expect(
    averages(
      [0, 2 * hour, 4 * hour, 6 * hour],
      [
        point(0, 30, 3600),
        point(hour, 26, 1200),
        point(2 * hour, 15, 0),
        point(6 * hour, 0, 3600),
      ],
      7 * hour,
    ),
  ).toEqual([29, null, null, 0]);
});

it("uses the home's calendar days through a clock change and isolates disabled sensors", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-10-26T12:00:00Z"));
    const flow = { device: "1", capability: "a", intervalMinutes: null };
    const back = { ...flow, device: "2" };
    const clock = homeClock({
      language: "en",
      timeZone: "Europe/Zurich",
      hourCycle: "24h",
    });
    const statistics = vi.fn(async ({ device }: { device: string }) => ({
      kept: device === "1",
      fields: {
        value: [
          { start: "2026-10-25T00:00:00Z", mean: 31, seconds: 3600 },
          { start: "2026-10-25T01:00:00Z", mean: 29, seconds: 3600 },
          { start: "2026-10-25T23:00:00Z", mean: 25, seconds: 3600 },
        ],
      },
    }));
    const ctx = {
      clock: async () => clock,
      history: { statistics },
    } as unknown as AppContext;
    const settings = {
      distribution: "floor",
      flow,
      back,
      outside: "none",
    } as Setup;
    const access = {
      canReadSensors: true,
      canReadHistory: true,
      weather: null,
      sensors: [flow, back].map((s) => ({
        ...s,
        name: s.device,
        value: 20,
        available: true,
        at: null,
      })),
    };
    const week = await temperatureHistory(ctx, settings, access, true);
    expect(week.times[6]! - week.times[5]!).toBe(25 * 3600000);
    expect(week.flow).toEqual([null, null, null, null, null, 30, 25]);
    expect(week.disabled).toEqual(["back"]);
    expect(week.back).toEqual([]);
    expect(week.outside).toEqual([]);
    statistics.mockClear();
    const day = await temperatureHistory(
      ctx,
      settings,
      { ...access, canReadHistory: false },
      false,
    );
    expect(day.times).toHaveLength(288);
    expect(day.flow).toEqual([]);
    expect(statistics).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
