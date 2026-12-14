import { fileURLToPath } from "node:url";
import {
  createAppContext,
  type CoreCalls,
  type ActionDefinition,
} from "@meetsanctum/app-sdk";
import { createTestStorage } from "@meetsanctum/app-testkit";
import { it, expect, vi, afterEach } from "vitest";
import app from "../src/index.js";
import { type Entry, type Snapshot, type Setup, volume } from "../src/model.js";
import { energyWords } from "../src/words.js";
import { oil, consumption } from "../src/oil.js";

const settings: Setup = {
  source: "oil",
  sourceName: "Boiler",
  distribution: "floor",
  distributionName: "Ground floor",
  outside: "weather",
  flow: null,
  back: null,
  tank: true,
  battery: false,
  capacity: 4000,
  reserve: 300,
  lead: 14,
  currency: "CHF",
  tankName: "Cellar",
  batteryName: "Home",
  batteryCapacity: 13.5,
  charge: null,
};
const reading = (
  date: string,
  value: number,
  unitCost: number | null = null,
): Extract<Entry, { kind: "reading" }> => ({
  kind: "reading",
  level: { unit: "litres", value },
  date,
  resolution: 1,
  unitCost,
  correction: false,
});
const start = reading("2026-12-05", 1926.8, 1.15);
const end = reading("2026-12-12", 1840);
const delivery: Entry = {
  kind: "delivery",
  date: end.date,
  litres: 1000,
  invoiceCents: 123000,
};
it("values consumption before a refill and carries the blended rate forward", () => {
  const info = oil(settings, [start, end], end.date);
  expect(info.daily).toBeCloseTo(12.4);
  expect(info.order).toBe("2027-04-01");
  expect(info.reserveDate).toBe("2027-04-15");
  const next = oil(settings, [start, end, delivery], end.date);
  expect(next.amount).toBe(2840);
  expect(next.rate).toBeCloseTo(3346 / 2840, 8);
  expect(next.paid).toBe(1230);
  expect(consumption(next.usage, 7, end.date)?.cost).toBeCloseTo(99.82);
  expect(oil(settings, [start, end, delivery], "2027-01-01").paid).toBe(0);
  const later = reading("2026-12-19", 2740);
  const used = oil(settings, [start, end, delivery, later], later.date);
  expect(consumption(used.usage, 7, later.date)).toMatchObject({ used: 100 });
  expect(consumption(used.usage, 7, later.date)?.cost).toBeCloseTo(
    (100 * 3346) / 2840,
    8,
  );
});
it("keeps costs unknown after a refill without a reading until a new unit cost is recorded", () => {
  const entries: Entry[] = [
    reading("2026-12-01", 2000, 1),
    { ...delivery, date: "2026-12-08", invoiceCents: 200000 },
    reading("2026-12-09", 2800),
    reading("2026-12-10", 2700),
  ];
  const unknown = oil(settings, entries, "2026-12-10");
  expect(unknown.rate).toBeNull();
  expect(unknown.usage.map((u) => u.cost)).toEqual([null, null]);
  const corrected = oil(
    settings,
    [
      ...entries,
      { ...reading("2026-12-10", 2700, 1.5), correction: true },
      reading("2026-12-11", 2600),
    ],
    "2026-12-11",
  );
  expect(corrected.rate).toBe(1.5);
  expect(corrected.usage.at(-1)?.cost).toBe(150);
});
it("anchors dates to readings and withholds estimates over gaps and small changes", () => {
  const check = (rows: Entry[], today = end.date) => oil(settings, rows, today);
  expect(check([start, end], "2026-12-18").order).toBe(
    check([start, end]).order,
  );
  expect(check([start, end], "2027-01-11")).toMatchObject({
    order: null,
    daily: null,
    stale: true,
  });
  for (const rows of [
    [end],
    [start, reading("2026-12-11", 1800)],
    [start, reading(end.date, 1926)],
    [start, reading(end.date, 2100)],
    [reading("2026-10-01", 2000), end],
    [start, { ...end, correction: true } as Entry],
  ]) {
    expect(check(rows).order).toBeNull();
  }
  expect(check([reading(end.date, 300)], "2027-03-01")).toMatchObject({
    due: true,
    reserveReached: true,
    stale: true,
  });
});
it("does not invent a price or spread a multi-week reading across days", () => {
  const info = oil(settings, [reading("2026-11-14", 2000), end], end.date);
  expect(consumption(info.usage, 7, end.date)).toBeNull();
  expect(consumption(info.usage, 30, end.date)).toMatchObject({
    used: 160,
    cost: null,
  });
  expect(info.period).toBe(28);
});
it("withholds stale forecast advice while keeping measured reserve warnings", () => {
  const rows = [reading("2026-12-05", 1000), reading("2026-12-12", 900)];
  expect(oil(settings, rows, "2027-01-10")).toMatchObject({
    stale: false,
    due: true,
  });
  expect(oil(settings, rows, "2027-02-01")).toMatchObject({
    stale: true,
    due: false,
    daily: null,
    order: null,
    reserveDate: null,
    needsReading: true,
  });
  expect(
    oil(settings, [...rows, reading("2026-12-19", 300)], "2027-02-01"),
  ).toMatchObject({ stale: true, due: true, reserveReached: true });
});
it("only accepts litres or volume percentages", () => {
  for (const unit of ["height", "distance", "cm"])
    expect(volume.safeParse({ unit, value: 50 }).success).toBe(false);
  expect(volume.safeParse({ unit: "percent", value: 100.1 }).success).toBe(
    false,
  );
});

afterEach(() => vi.useRealTimers());
it("schedules startup observations through the declared action without accessing storage", async () => {
  const schedule = vi.fn();
  const ctx = {
    jobs: { schedule },
    get storage() {
      throw new Error("Startup must collect through an action");
    },
  } as unknown as Parameters<NonNullable<typeof app.start>>[0];
  await app.start?.(ctx, { reason: "started" });
  expect(
    schedule.mock.calls.map(([job]) => ({
      ...job,
      action: job.action.id,
    })),
  ).toEqual([
    {
      key: "weather",
      action: "energy.observe",
      input: {},
      when: { every: 3600 },
    },
    {
      key: "weather-start",
      action: "energy.observe",
      input: {},
      when: { at: expect.any(String) },
    },
  ]);
});

it("uses each probe's report time even while other probes keep the device online", async () => {
  const storage = createTestStorage({
    migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)),
  });
  const core = {
    permissions: async () => ["devices.read:sensor"],
    homeClock: async () => ({ timeZone: "Europe/Zurich", hourCycle: "24h" }),
    query: storage.query,
    devices: async () => [
      {
        id: "pipes",
        name: "Heating",
        availability: "online",
        lastSeenAt: "2026-12-12T12:00:00Z",
        capabilities: [
          {
            id: "flow",
            kind: "sensor",
            features: { measures: "temperature" },
            state: { value: 31 },
            reportedAt: "2026-12-12T12:00:00Z",
          },
          {
            id: "back",
            kind: "sensor",
            features: { measures: "temperature" },
            state: { value: 28 },
            reportedAt: "2026-12-12T10:00:00Z",
          },
          {
            id: "unknown",
            kind: "sensor",
            features: { measures: "temperature" },
            state: { value: 20 },
          },
        ],
      },
    ],
  } as unknown as CoreCalls;
  const ctx = createAppContext({
    core,
    appId: app.id,
    actor: { kind: "app", id: app.id },
  });
  const action = app.actions.find(
    (a) => a.id === "energy.overview",
  ) as ActionDefinition;
  try {
    const result = action.output.parse(await action.run(ctx, {})) as Snapshot;
    expect(result.sensors.map(({ at }) => at)).toEqual([
      "2026-12-12T12:00:00Z",
      "2026-12-12T10:00:00Z",
      null,
    ]);
  } finally {
    storage.close();
  }
});

it("persists the home's setup and ledger across calls, refusing conflicts and overfills", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-11T23:30:00Z"));
  const storage = createTestStorage({
    migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)),
  });
  const core = {
    query: storage.query,
    permissions: async () => [],
    homeClock: async () => ({ timeZone: "Europe/Zurich", hourCycle: "24h" }),
  } as unknown as CoreCalls;
  const call = async (id: string, input: object) => {
    const action = app.actions.find((a) => a.id === id) as ActionDefinition;
    const ctx = createAppContext({
      core,
      appId: app.id,
      actor: { kind: "user", id: "person" },
    });
    return action.output.parse(
      await action.run(ctx, action.input.parse(input)),
    );
  };
  const load = async () => (await call("energy.overview", {})) as Snapshot;
  const save = (revision: number, settings: Setup) =>
    call("energy.update", { revision, change: { type: "setup", settings } });
  const record = (revision: number, entry: Entry) =>
    call("energy.update", { revision, change: { type: "record", entry } });
  try {
    expect(await load()).toMatchObject({
      revision: 0,
      today: end.date,
      entries: [],
      canReadWeather: false,
      sensors: [],
    });
    const probe = {
      device: "device",
      capability: "probe",
      intervalMinutes: null,
    };
    await expect(
      save(0, { ...settings, flow: probe, back: probe }),
    ).rejects.toMatchObject({ code: "conflict" });
    await save(0, settings);
    await expect(save(0, settings)).rejects.toMatchObject({ code: "conflict" });
    await record(1, start);
    await record(2, { ...end, level: { unit: "percent", value: 46 } } as Entry);
    await expect(
      record(3, { ...delivery, litres: 2200 }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(record(3, reading("2026-12-13", 1800))).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(record(3, start)).rejects.toMatchObject({ code: "conflict" });
    await record(3, delivery);
    const locked = await load();
    for (const change of [
      { capacity: 5000 },
      { currency: "EUR" },
      { reserve: settings.capacity },
      { reserve: settings.capacity + 1 },
    ] as const) {
      await expect(save(4, { ...settings, ...change })).rejects.toMatchObject({
        code: "conflict",
      });
      expect(await load()).toEqual(locked);
    }
    await save(4, { ...settings, tank: false, battery: true, charge: 65 });
    await save(5, settings);
    const result = await load();
    expect(result.revision).toBe(6);
    expect(result.entries).toHaveLength(3);
    expect(oil(settings, result.entries, end.date).amount).toBe(2840);
  } finally {
    storage.close();
  }
});

it("keeps only current hourly observations, honours permissions and never uses forecast hours", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-12T12:30:00Z"));
  const storage = createTestStorage({
    migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)),
  });
  let granted = true;
  const current = {
    updatedAt: "2026-12-12T12:00:00Z",
    timeZone: "Europe/Zurich",
    days: [],
    current: { temperatureC: 3.2, weatherCode: null, isDay: true },
  };
  const core = {
    query: storage.query,
    permissions: async () =>
      granted ? ["entities.read:weather.forecast"] : [],
    homeClock: async () => ({ timeZone: "Europe/Zurich", hourCycle: "24h" }),
    entities: async () => [
      {
        app: "example",
        key: "outside",
        type: "weather.forecast",
        state: current,
      },
    ],
  } as unknown as CoreCalls;
  const ctx = createAppContext({
    core,
    appId: app.id,
    actor: { kind: "app", id: app.id },
  });
  const call = async (id: string, input: object = {}) => {
    const action = app.actions.find((a) => a.id === id) as ActionDefinition;
    return action.output.parse(
      await action.run(ctx, action.input.parse(input)),
    );
  };
  const read = async () => (await call("energy.overview")) as Snapshot;
  try {
    await call("energy.update", {
      revision: 0,
      change: { type: "setup", settings },
    });
    await call("energy.observe");
    await call("energy.observe");
    expect((await read()).weatherHistory).toEqual([
      { at: current.updatedAt, value: 3.2 },
    ]);
    const outside = async (period: "day" | "week") =>
      (
        (await call("energy.history", { period })) as {
          outside: (number | null)[];
        }
      ).outside;
    const day = await outside("day");
    expect(day.slice(-7)).toEqual([null, 3.2, 3.2, 3.2, 3.2, 3.2, 3.2]);
    expect((await outside("week")).at(-1)).toBe(3.2);
    vi.setSystemTime(new Date("2026-12-12T14:00:00Z"));
    expect((await outside("day")).slice(-12)).toEqual(Array(12).fill(null));
    current.updatedAt = "2026-12-12T10:30:00Z";
    await call("energy.observe");
    expect((await read()).weatherHistory).toHaveLength(1);
    granted = false;
    expect(await outside("day")).toEqual([]);
    expect(await read()).toMatchObject({ weather: null, weatherHistory: [] });
    granted = true;
    await call("energy.update", {
      revision: 1,
      change: { type: "setup", settings: { ...settings, outside: "none" } },
    });
    expect(await read()).toMatchObject({ weather: null, weatherHistory: [] });
    const preview = () => call("energy.overview", { previewWeather: true });
    expect(await preview()).toMatchObject({
      weather: { value: 3.2 },
      weatherHistory: [],
    });
    granted = false;
    expect(await preview()).toMatchObject({
      weather: null,
      weatherHistory: [],
    });
  } finally {
    storage.close();
  }
});

it.each(["en", "de"] as const)(
  "stores automatic equipment names in the home's %s language",
  async (language) => {
    const storage = createTestStorage({
      migrationsFolder: fileURLToPath(
        new URL("../migrations", import.meta.url),
      ),
    });
    const ctx = createAppContext({
      core: {
        query: storage.query,
        permissions: async () => [],
        homeClock: async () => ({
          timeZone: "Europe/Zurich",
          hourCycle: "24h",
          language,
        }),
      } as unknown as CoreCalls,
      appId: app.id,
      actor: { kind: "user", id: "person" },
    });
    const call = async (id: string, input: object) => {
      const action = app.actions.find((a) => a.id === id) as ActionDefinition;
      return action.output.parse(
        await action.run(ctx, action.input.parse(input)),
      );
    };
    const load = async () => (await call("energy.overview", {})) as Snapshot;
    const w = energyWords[language];
    const other = energyWords[language === "en" ? "de" : "en"];
    try {
      expect((await load()).settings.tankName).toBe(w.tank);
      for (const [revision, words] of [other, w].entries()) {
        await call("energy.update", {
          revision,
          change: {
            type: "setup",
            settings: {
              ...settings,
              sourceName: words.oil,
              distributionName: words.floor,
              tankName: words.tank,
              batteryName: words.battery,
            },
          },
        });
        expect((await load()).settings).toMatchObject({
          sourceName: w.oil,
          distributionName: w.floor,
          tankName: w.tank,
          batteryName: w.battery,
        });
      }
      await call("energy.update", {
        revision: 2,
        change: { type: "setup", settings },
      });
      expect((await load()).settings).toEqual(settings);
    } finally {
      storage.close();
    }
  },
);

it("reads a setup saved with one storage as the tank and battery flags", async () => {
  const { stored } = await import("../src/model.js");
  const { tank, battery, ...rest } = settings;
  expect(stored({ ...rest, storage: "battery" } as never)).toMatchObject({
    tank: false,
    battery: true,
  });
  expect(stored({ ...rest, storage: "tank" } as never)).toMatchObject({
    tank: true,
    battery: false,
  });
  expect(stored(settings)).toBe(settings);
  void tank;
  void battery;
});
