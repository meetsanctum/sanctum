import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  forecastType,
  type DeviceInfo,
  type EntityInfo,
  type OutsideTemperature,
} from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { createActivity } from "../src/activity/activity.js";
import { openCoreDatabase } from "../src/database.js";
import {
  createOutside,
  type OutsideReadingChange,
} from "../src/outside/outside.js";

// The home's outside temperature: the source the household chose, Weather
// until then, out of date after a day, and its history part by part.

const hour = 60 * 60_000;
const start = Date.parse("2026-12-13T12:00:00Z");

const closing: (() => void)[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const close of closing.splice(0)) close();
});

function forecast(temperatureC: number | null, updatedAt: number): EntityInfo {
  return {
    app: "sanctum.weather",
    key: "forecast",
    type: forecastType.id,
    name: "Weather",
    state: {
      timeZone: "Europe/Zurich",
      updatedAt: new Date(updatedAt).toISOString(),
      current: { temperatureC, weatherCode: 3, isDay: true },
      days: [],
    },
    updatedAt: new Date(updatedAt).toISOString(),
  } as EntityInfo;
}

function sensor(
  value: number | null,
  reportedAt: number | null,
  name = "Terrace",
): DeviceInfo {
  return {
    id: "terrace",
    name,
    roomId: null,
    availability: "online",
    capabilities: [
      {
        id: "temperature",
        kind: "sensor",
        features: { measures: "temperature" },
        state: value === null ? null : { value },
        observed: value === null ? null : { value },
        changedAt: reportedAt && new Date(reportedAt).toISOString(),
        reportedAt: reportedAt && new Date(reportedAt).toISOString(),
      },
    ],
  } as unknown as DeviceInfo;
}

async function outsideFor(
  options: {
    entities?: EntityInfo[];
    devices?: DeviceInfo[];
    ticking?: boolean;
  } = {},
) {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-outside-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const database = openCoreDatabase(folder);
  closing.push(database.close);
  const clock = { now: start };
  const now = () => new Date(clock.now);
  const activity = createActivity(database.db, { now });
  const home = {
    entities: options.entities ?? [],
    devices: options.devices ?? [],
  };
  const changes: OutsideReadingChange[] = [];
  const statistics = vi.fn().mockReturnValue({
    kept: true,
    fields: { value: [] },
  });
  const outsideOptions: Parameters<typeof createOutside>[1] = {
    devices: {
      list: () => home.devices,
      get: (id) => home.devices.find((device) => device.id === id) ?? null,
    },
    entities: {
      list: ({ type } = {}) =>
        home.entities.filter((entity) => !type || entity.type === type),
      get: (app, key) =>
        home.entities.find(
          (entity) => entity.app === app && entity.key === key,
        ) ?? null,
    },
    sensorHistory: { statistics },
    record: activity.for("places"),
    onChange: (change) => changes.push(change),
    log() {},
    now,
  };
  let outside = createOutside(database.db, outsideOptions);
  closing.push(() => outside.close());
  outside.start({ ticking: options.ticking ?? false });
  const tablet = { clientId: "tablet" };
  const sources = () =>
    database.db.$client
      .prepare("select at, kind from outside_sources order by id")
      .all()
      .map((row) => {
        const { at, kind } = row as { at: number; kind: string };
        return [at - start, kind];
      });
  return {
    outside,
    restart() {
      outside.close();
      outside = createOutside(database.db, outsideOptions);
      outside.start({ ticking: false });
      return outside;
    },
    clock,
    home,
    changes,
    statistics,
    activity,
    tablet,
    sources,
    db: database.db,
  };
}

describe("the outside temperature", () => {
  it("follows Weather until someone chooses, and has none without a forecast", async () => {
    const { outside, home, changes } = await outsideFor();
    expect(outside.temperature()).toBeNull();
    home.entities = [forecast(4.5, start - 10 * 60_000)];
    outside.entityChanged({
      app: "sanctum.weather",
      key: "forecast",
      before: null,
      after: home.entities[0]!,
    });
    expect(outside.temperature()).toEqual({
      source: { kind: "weather", app: "sanctum.weather", key: "forecast" },
      temperatureC: 4.5,
      observedAt: new Date(start - 10 * 60_000).toISOString(),
      outOfDate: false,
      outOfDateAt: new Date(start - 10 * 60_000 + 24 * hour).toISOString(),
    });
    expect(changes).toHaveLength(1);
    expect(outside.settings()).toMatchObject({
      chosen: null,
      weatherHistoryKept: true,
      weather: [{ app: "sanctum.weather", name: "Weather", temperatureC: 4.5 }],
    });
  });

  it("reads the chosen sensor, with its name, and none once it's removed", async () => {
    const terrace = sensor(-2, start - 5 * 60_000);
    const { outside, home, changes, tablet, activity } = await outsideFor({
      entities: [forecast(4.5, start)],
      devices: [terrace],
    });
    // Starting with Weather already there is no change to tell apps of.
    expect(outside.temperature()?.temperatureC).toBe(4.5);
    expect(changes).toEqual([]);
    const settings = outside.change(tablet, {
      chosen: { kind: "device", device: "terrace", capability: "temperature" },
    });
    expect(settings.reading).toMatchObject({
      source: {
        kind: "device",
        device: "terrace",
        capability: "temperature",
        name: "Terrace",
      },
      temperatureC: -2,
      outOfDate: false,
    });
    expect(
      activity.recent().map(({ action, detail }) => [action, detail]),
    ).toContainEqual(["outside.choose", { kind: "device" }]);

    home.devices = [];
    outside.deviceChanged({ id: "terrace", before: terrace, after: null });
    expect(outside.temperature()).toBeNull();
    // Never Weather in its place: the household sees why there's none.
    expect(outside.settings()).toMatchObject({
      chosen: { kind: "none" },
      removed: "Terrace",
      reading: null,
    });
    expect(changes.at(-1)?.after).toBeNull();
  });

  it("refuses a source that isn't there", async () => {
    const { outside, tablet } = await outsideFor({
      entities: [forecast(4.5, start)],
    });
    expect(() =>
      outside.change(tablet, {
        chosen: { kind: "device", device: "nope", capability: "temperature" },
      }),
    ).toThrow("not_found");
    expect(() =>
      outside.change(tablet, {
        chosen: { kind: "weather", app: "sanctum.other", key: "forecast" },
      }),
    ).toThrow("not_found");
    expect(outside.settings().chosen).toBeNull();
  });

  it("goes out of date a day after its latest value, and tells of it once", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { outside, clock, changes, tablet } = await outsideFor({
      devices: [sensor(3, start - hour)],
    });
    outside.change(tablet, {
      chosen: { kind: "device", device: "terrace", capability: "temperature" },
    });
    expect(changes).toHaveLength(1);
    clock.now = start + 23 * hour - 1;
    vi.advanceTimersByTime(23 * hour - 1);
    expect(outside.temperature()?.outOfDate).toBe(false);
    clock.now = start + 23 * hour;
    vi.advanceTimersByTime(1);
    const stale = outside.temperature() as OutsideTemperature;
    // The value and its time stay; only whether it's out of date changes.
    expect(stale).toMatchObject({ temperatureC: 3, outOfDate: true });
    expect(changes).toHaveLength(2);
    expect(changes[1]!.before?.outOfDate).toBe(false);
    // An hour more of ageing tells nothing new.
    clock.now += hour;
    vi.advanceTimersByTime(hour);
    expect(changes).toHaveLength(2);
  });

  it("checks a future forecast's expiry at most once a day", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const timeout = vi.spyOn(globalThis, "setTimeout");
    const { outside, clock, changes } = await outsideFor({
      entities: [forecast(4, start + 30 * 24 * hour)],
    });
    expect(timeout.mock.calls.at(-1)?.[1]).toBe(24 * hour);
    for (let day = 1; day <= 31; day++) {
      clock.now = start + day * 24 * hour;
      vi.advanceTimersByTime(24 * hour);
      expect(outside.temperature()?.outOfDate).toBe(day === 31);
    }
    expect(changes).toHaveLength(1);
    expect(timeout.mock.calls).toHaveLength(31);
    timeout.mockRestore();
  });

  it("tells of a change in value, not of a report that says the same", async () => {
    const { outside, home, changes, tablet, clock } = await outsideFor({
      devices: [sensor(3, start)],
    });
    outside.change(tablet, {
      chosen: { kind: "device", device: "terrace", capability: "temperature" },
    });
    const told = changes.length;
    outside.deviceChanged({
      id: "terrace",
      before: home.devices[0]!,
      after: home.devices[0]!,
    });
    expect(changes).toHaveLength(told);
    clock.now += 60_000;
    home.devices = [sensor(2.5, clock.now)];
    outside.deviceChanged({
      id: "terrace",
      before: null,
      after: home.devices[0]!,
    });
    expect(changes).toHaveLength(told + 1);
    expect(changes.at(-1)?.after?.temperatureC).toBe(2.5);
  });

  it("keeps a chosen Weather without a current temperature", async () => {
    const { outside, home, tablet } = await outsideFor({
      entities: [forecast(4.5, start)],
    });
    outside.change(tablet, {
      chosen: { kind: "weather", app: "sanctum.weather", key: "forecast" },
    });
    home.entities = [forecast(null, start)];
    outside.entityChanged({
      app: "sanctum.weather",
      key: "forecast",
      before: forecast(4.5, start),
      after: home.entities[0]!,
    });
    expect(outside.temperature()).toMatchObject({
      source: { kind: "weather" },
      temperatureC: null,
      observedAt: new Date(start).toISOString(),
      outOfDate: false,
    });
  });

  it.each(["removed", "type changed"])(
    "clears an explicitly chosen forecast when it is %s",
    async (change) => {
      const before = forecast(4.5, start);
      const other = { ...before, key: "other" };
      const { outside, home, tablet, changes, sources, restart } =
        await outsideFor({ entities: [before, other] });
      outside.change(tablet, {
        chosen: { kind: "weather", app: before.app, key: before.key },
      });
      const after =
        change === "removed" ? null : { ...before, type: "sanctum.example" };
      home.entities = [...(after ? [after] : []), other];
      outside.entityChanged({
        app: before.app,
        key: before.key,
        before,
        after,
      });
      expect(outside.settings()).toMatchObject({
        chosen: { kind: "none" },
        removed: "Weather",
        reading: null,
      });
      expect(changes.at(-1)?.after).toBeNull();
      expect(sources().at(-1)).toEqual([0, "none"]);
      expect(restart().settings()).toMatchObject({
        chosen: { kind: "none" },
        removed: "Weather",
        reading: null,
      });
    },
  );

  it("keeps a chosen forecast when another app or key loses its forecast", async () => {
    const chosen = forecast(4.5, start);
    const { outside, tablet } = await outsideFor({ entities: [chosen] });
    const source = {
      kind: "weather" as const,
      app: chosen.app,
      key: chosen.key,
    };
    outside.change(tablet, { chosen: source });
    for (const before of [
      { ...chosen, app: "sanctum.example" },
      { ...chosen, key: "other" },
    ]) {
      outside.entityChanged({
        app: before.app,
        key: before.key,
        before,
        after: null,
      });
      expect(outside.settings()).toMatchObject({
        chosen: source,
        removed: null,
      });
    }
  });

  it("keeps automatic selection when its forecast goes away", async () => {
    const before = forecast(4.5, start);
    const other = { ...before, key: "other" };
    const { outside, home } = await outsideFor({ entities: [before, other] });
    home.entities = [other];
    outside.entityChanged({
      app: before.app,
      key: before.key,
      before,
      after: null,
    });
    expect(outside.settings()).toMatchObject({
      chosen: null,
      removed: null,
      reading: { source: { kind: "weather", app: other.app, key: other.key } },
    });
  });

  it.each(["removed", "humidity", "switch"])(
    "clears a chosen sensor when its temperature capability is %s",
    async (change) => {
      const before = sensor(2, start);
      const { outside, home, tablet, changes, restart } = await outsideFor({
        entities: [forecast(4.5, start)],
        devices: [before],
      });
      outside.change(tablet, {
        chosen: {
          kind: "device",
          device: before.id,
          capability: "temperature",
        },
      });
      const after = {
        ...before,
        capabilities:
          change === "removed"
            ? []
            : [
                {
                  ...before.capabilities[0],
                  kind: change === "switch" ? "switch" : "sensor",
                  features: { measures: "humidity" },
                },
              ],
      } as unknown as DeviceInfo;
      home.devices = [after];
      outside.deviceChanged({ id: before.id, before, after });
      expect(outside.settings()).toMatchObject({
        chosen: { kind: "none" },
        removed: "Terrace",
        reading: null,
      });
      expect(changes.at(-1)?.after).toBeNull();
      expect(restart().settings()).toMatchObject({
        chosen: { kind: "none" },
        removed: "Terrace",
        reading: null,
      });
    },
  );
});

describe("the outside temperature's history", () => {
  it("records Weather once per forecast, only while it's the source", async () => {
    const { outside, home, clock, tablet, db } = await outsideFor({
      entities: [forecast(4, start)],
      devices: [sensor(1, start)],
    });
    const recorded = () =>
      db.$client
        .prepare("select at, temperature_c as c from outside_weather")
        .all()
        .map((row) => {
          const { at, c } = row as { at: number; c: number };
          return [at - start, c];
        });
    const published = (entity: EntityInfo) => {
      home.entities = [entity];
      outside.entityChanged({
        app: entity.app,
        key: entity.key,
        before: null,
        after: entity,
      });
    };
    // The same forecast again records nothing more; one without a
    // temperature records nothing.
    published(forecast(4, start));
    clock.now += hour;
    published(forecast(null, start + hour));
    clock.now += hour;
    published(forecast(5, start + 2 * hour));
    expect(recorded()).toEqual([
      [0, 4],
      [2 * hour, 5],
    ]);
    outside.change(tablet, {
      chosen: { kind: "device", device: "terrace", capability: "temperature" },
    });
    clock.now += hour;
    published(forecast(6, start + 3 * hour));
    expect(recorded()).toHaveLength(2);
  });

  it("answers each source's span apart, Weather's from its readings", async () => {
    const { outside, home, clock, tablet, statistics, sources } =
      await outsideFor({
        entities: [forecast(4, start)],
        devices: [sensor(1, start)],
      });
    clock.now += hour;
    home.entities = [forecast(6, start + hour)];
    outside.entityChanged({
      app: "sanctum.weather",
      key: "forecast",
      before: null,
      after: home.entities[0]!,
    });
    clock.now = start + 4 * hour;
    outside.change(tablet, {
      chosen: { kind: "device", device: "terrace", capability: "temperature" },
    });
    clock.now = start + 6 * hour;
    expect(sources()).toEqual([
      [0, "weather"],
      [4 * hour, "device"],
    ]);
    statistics.mockReturnValue({
      kept: true,
      fields: {
        value: [
          {
            start: new Date(start + 4 * hour).toISOString(),
            mean: 1,
            min: 1,
            max: 1,
            seconds: 3600,
          },
        ],
      },
    });
    const history = outside.history({
      period: "hour",
      from: new Date(start - 2 * hour),
      to: new Date(start + 6 * hour),
    });
    expect(history.parts).toEqual([
      {
        source: { kind: "weather", app: "sanctum.weather", key: "forecast" },
        from: new Date(start).toISOString(),
        to: new Date(start + 4 * hour).toISOString(),
        kept: true,
        // Each reading stands for an hour, then nothing is known.
        statistics: [
          {
            start: new Date(start).toISOString(),
            mean: 4,
            min: 4,
            max: 4,
            seconds: 3600,
          },
          {
            start: new Date(start + hour).toISOString(),
            mean: 6,
            min: 6,
            max: 6,
            seconds: 3600,
          },
        ],
      },
      {
        source: {
          kind: "device",
          device: "terrace",
          capability: "temperature",
        },
        from: new Date(start + 4 * hour).toISOString(),
        to: new Date(start + 6 * hour).toISOString(),
        kept: true,
        statistics: [expect.objectContaining({ mean: 1 })],
      },
    ]);
    expect(statistics).toHaveBeenCalledWith(
      { kinds: new Set(["sensor"]) },
      {
        device: "terrace",
        capability: "temperature",
        period: "hour",
        from: new Date(start + 4 * hour),
        to: new Date(start + 6 * hour),
      },
    );
    expect(() =>
      outside.history({
        period: "5m",
        from: new Date(start - 3 * 24 * hour),
        to: new Date(start),
      }),
    ).toThrow("invalid_request");
  });

  it("keeps cached forecasts out of a disabled history interval after restarting", async () => {
    const { outside, restart, clock, tablet, home, db } = await outsideFor({
      entities: [forecast(4, start)],
    });
    clock.now = start + 10 * 60_000;
    outside.change(tablet, { weatherHistoryKept: false });
    clock.now = start + 50 * 60_000;
    outside.change(tablet, { weatherHistoryKept: true });
    const restarted = restart();
    expect(db.$client.prepare("select * from outside_weather").all()).toEqual(
      [],
    );
    clock.now = start + hour;
    home.entities = [forecast(5, clock.now)];
    restarted.entityChanged({
      app: "sanctum.weather",
      key: "forecast",
      before: null,
      after: home.entities[0]!,
    });
    clock.now = start + 2 * hour;
    expect(
      restarted.history({
        period: "5m",
        from: new Date(start),
        to: new Date(clock.now),
      }).parts[0]?.statistics,
    ).toEqual(
      Array.from({ length: 12 }, (_, index) => ({
        start: new Date(start + hour + index * 5 * 60_000).toISOString(),
        mean: 5,
        min: 5,
        max: 5,
        seconds: 300,
      })),
    );
  });

  it("deletes Weather's history when the household stops keeping it", async () => {
    const { outside, clock, tablet, db, activity } = await outsideFor({
      entities: [forecast(4, start)],
    });
    clock.now = start + 2 * hour;
    outside.change(tablet, { weatherHistoryKept: false });
    const count = () =>
      (
        db.$client
          .prepare("select count(*) as rows from outside_weather")
          .get() as { rows: number }
      ).rows;
    expect(count()).toBe(0);
    const history = outside.history({
      period: "hour",
      from: new Date(start),
      to: new Date(start + 2 * hour),
    });
    expect(history.parts).toMatchObject([{ kept: false, statistics: [] }]);
    expect(activity.recent().map(({ action }) => action)).toContain(
      "outside.forgetWeather",
    );
  });
});
