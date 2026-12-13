import {
  defineAction,
  defineApp,
  forecastType,
  type CoreEvent,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { followRefusal } from "../src/app-host/app-access.js";
import { openLive, settled } from "./devices-support.js";
import type { AppPackage } from "./runner-apps.js";
import { claimed, get, post, testCore, type TestCore } from "./support.js";

// The outside temperature through the core: Settings → Household's routes,
// every client's live updates, and apps that read and follow it.

const reading = defineAction({
  id: "outside.now",
  title: "The outside temperature",
  tier: "read",
  input: z.object({}),
  output: z.unknown(),
  async run(ctx) {
    return { temperature: await ctx.outside.temperature() };
  },
});

function app(id: string, permissions: string[], heard?: CoreEvent[]) {
  return {
    origin: "official" as const,
    app: defineApp({
      id,
      name: "Outside",
      version: "0.1.0",
      core: "^2.0.0",
      permissions: permissions.map((id) => ({ id, reason: "For the test." })),
      actions: [reading],
      events: [],
      async start(ctx) {
        if (heard) {
          await ctx.events.on("outside.changed", async (event) => {
            heard.push(event);
          });
        }
      },
    }),
  } satisfies AppPackage;
}

function forecastAt(core: TestCore, temperatureC: number) {
  core.entities.publish("sanctum.weather", {
    type: forecastType.id,
    key: "forecast",
    name: "Weather",
    state: {
      timeZone: "Europe/Zurich",
      updatedAt: core.now().toISOString(),
      current: { temperatureC, weatherCode: 3, isDay: true },
      days: [],
    },
  });
}

function terrace(core: TestCore, value: number) {
  const { id } = core.devices.register("sanctum.example", {
    key: "terrace",
    name: "Terrace",
    type: "sensor",
    capabilities: [
      {
        id: "temperature",
        kind: "sensor",
        features: { measures: "temperature" },
      },
    ],
  });
  core.devices.report("sanctum.example", {
    key: "terrace",
    availability: "online",
    states: { temperature: { value } },
  });
  return id;
}

describe("the outside temperature in the core", () => {
  it("follows Weather, takes a sensor from Household and tells every client", async () => {
    const core = await testCore();
    const maya = await claimed(core);
    const live = await openLive(core, maya.token);
    forecastAt(core, 4.5);

    const first = (await get(core, "/api/outside", maya)).json();
    expect(first).toMatchObject({
      chosen: null,
      reading: { source: { kind: "weather" }, temperatureC: 4.5 },
      weather: [{ app: "sanctum.weather", name: "Weather" }],
    });

    const device = terrace(core, -1.5);
    const chosen = await post(
      core,
      "/api/outside/update",
      { chosen: { kind: "device", device, capability: "temperature" } },
      maya,
    );
    expect(chosen.statusCode).toBe(200);
    expect(chosen.json().reading).toMatchObject({
      source: { kind: "device", device, name: "Temperature Sensor" },
      temperatureC: -1.5,
    });
    await expect
      .poll(() =>
        live.messages
          .filter((message) => message.type === "outside")
          .map(
            (message) =>
              (message.temperature as { temperatureC: number }).temperatureC,
          ),
      )
      .toEqual([4.5, -1.5]);
    await post(
      core,
      "/api/outside/update",
      { weatherHistoryKept: false },
      maya,
    );
    await expect
      .poll(
        () =>
          live.messages.filter((message) => message.type === "outside").length,
      )
      .toBe(3);
    expect(
      (await get(core, "/api/outside", maya)).json().weatherHistoryKept,
    ).toBe(false);
    live.socket.terminate();

    const missing = await post(
      core,
      "/api/outside/update",
      { chosen: { kind: "device", device: "nope", capability: "temperature" } },
      maya,
    );
    expect(missing.statusCode).toBe(404);
    const empty = await post(core, "/api/outside/update", {}, maya);
    expect(empty.statusCode).toBe(400);

    const from = new Date(core.now().getTime() - 60 * 60_000).toISOString();
    const to = core.now().toISOString();
    const history = await get(
      core,
      `/api/history/outside?${new URLSearchParams({ period: "hour", from, to })}`,
      maya,
    );
    expect(history.statusCode).toBe(200);
    expect(history.json()).toMatchObject({ period: "hour", from, to });
  });

  it("excludes sensor periods that extend past the source's selection", async () => {
    const core = await testCore();
    const maya = await claimed(core);
    const start = core.now().getTime();
    const hour = 60 * 60_000;
    const device = terrace(core, 2);
    await settled();
    await post(
      core,
      "/api/outside/update",
      {
        chosen: { kind: "device", device, capability: "temperature" },
      },
      maya,
    );
    core.advance(hour + 30 * 60_000);
    await post(core, "/api/outside/update", { chosen: { kind: "none" } }, maya);
    core.devices.report("sanctum.example", {
      key: "terrace",
      availability: "online",
      states: { temperature: { value: 20 } },
    });
    await settled();
    core.advance(30 * 60_000);
    const query = {
      device,
      capability: "temperature",
      period: "hour" as const,
      from: new Date(start),
      to: core.now(),
    };
    const statistics = core.history.statistics({}, query).fields.value!;
    expect(statistics).toHaveLength(2);
    expect(statistics[1]?.max).toBe(20);
    const parts = core.outside.history(query).parts;
    expect(parts).toHaveLength(1);
    expect(parts[0]?.statistics).toEqual([statistics[0]]);
  });

  it("is read by apps that hold outside.read, and followed by them", async () => {
    const heard: CoreEvent[] = [];
    const core = await testCore({
      apps: [
        app("sanctum.example.outside", ["outside.read"], heard),
        app("sanctum.example.rooms", []),
      ],
    });
    const maya = await claimed(core);
    await settled();
    const ask = (appId: string) =>
      post(core, `/api/apps/${appId}/actions/outside.now`, {}, maya);

    expect((await ask("sanctum.example.outside")).json()).toEqual({
      temperature: null,
    });
    forecastAt(core, 7);
    expect((await ask("sanctum.example.outside")).json()).toMatchObject({
      temperature: { temperatureC: 7, outOfDate: false },
    });
    const refused = await ask("sanctum.example.rooms");
    expect(refused.statusCode).toBeGreaterThanOrEqual(400);
    expect(refused.body).not.toContain("temperatureC");

    await expect
      .poll(() => heard)
      .toMatchObject([
        {
          name: "outside.changed",
          before: null,
          temperature: { temperatureC: 7 },
        },
      ]);
    expect(followRefusal("outside.changed", [])).toBe(
      "does not hold outside.read",
    );
    expect(followRefusal("outside.changed", ["outside.read"])).toBeNull();
  });
});
