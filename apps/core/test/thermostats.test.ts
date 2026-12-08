import { defineApp } from "@meetsanctum/app-sdk";
import { eq } from "drizzle-orm";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { deviceCapabilities } from "../src/devices/schema.js";
import {
  historySeries,
  historyStates,
  historyStatistics,
} from "../src/history/schema.js";
import { command, lampsCore, radio, settled } from "./devices-support.js";
import { loadAppPackage } from "./runner-apps.js";
import {
  claimed,
  fixtureApps,
  get,
  testCore,
  type TestCore,
} from "./support.js";

// Thermostats: a heating or cooling control is a `thermostat` capability,
// with its mode, its heating and cooling targets, the temperature it goes
// by and whether it heats or cools now. A command for a mode or a target
// waits for the thermostat's report. It has changed when its mode or a
// target is set, or it starts or stops heating or cooling, not with each
// tick of its temperature, which history still keeps.

const minute = 60_000;
const lampAppId = "sanctum.example";

async function thermostatCore(options: { confirmMs?: number } = {}) {
  const home = await lampsCore({ ...options, lampAppId });
  await radio.add("stat-1", "thermostat", "Office thermostat");
  await settled();
  const devices = (
    await get(home.core, "/api/devices", { token: home.maya.token })
  ).json();
  const thermostat = devices.find(
    (device: { driverName: string }) =>
      device.driverName === "Office thermostat",
  );
  return { ...home, thermostat: thermostat.id as string };
}

async function partOf(core: TestCore, token: string, id: string) {
  const devices = (await get(core, "/api/devices", { token })).json();
  return devices
    .find((each: { id: string }) => each.id === id)
    ?.capabilities.find((each: { kind: string }) => each.kind === "thermostat");
}

// The office thermostat as the lamps' radio first says it: heating to 20°.
const first = {
  mode: "heat",
  temperature: 19.5,
  heatTarget: 20,
  coolTarget: null,
  action: "heating",
};

// A heat pump that heats, cools and keeps a range, with targets at least
// a degree apart.
const heatPump = {
  key: "pump",
  name: "Heat pump",
  type: "thermostat" as const,
  capabilities: [
    {
      id: "thermostat",
      kind: "thermostat" as const,
      features: {
        modes: ["off", "heat", "cool", "auto"] as (
          "off" | "heat" | "cool" | "auto"
        )[],
        heat: { min: 7, max: 30, step: 0.5 },
        cool: { min: 16, max: 32, step: 0.5 },
        gap: 1,
      },
    },
  ],
};

describe("a thermostat", () => {
  it("comes in as one, with the targets it takes and what it is doing", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    const devices = (
      await get(core, "/api/devices", { token: maya.token })
    ).json();

    expect(
      devices.find((each: { id: string }) => each.id === thermostat),
    ).toMatchObject({
      type: "thermostat",
      capabilities: [
        {
          id: "thermostat",
          kind: "thermostat",
          features: {
            modes: ["off", "heat"],
            heat: { min: 5, max: 30, step: 0.5 },
          },
          state: first,
          sync: "synced",
        },
      ],
    });
  });

  it("waits for its report to confirm a target", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    radio.confirms = false;
    const answer = await command(core, maya.token, thermostat, "thermostat", {
      heatTarget: 21.5,
    });

    expect(answer.statusCode).toBe(200);
    expect(answer.json()).toMatchObject({
      sync: "pending",
      desired: { heatTarget: 21.5 },
      state: { heatTarget: 21.5 },
    });
    // A tick of its temperature confirms nothing.
    await radio.press("stat-1", { heatTarget: 20, temperature: 19.6 });
    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      sync: "pending",
      desired: { heatTarget: 21.5 },
    });
    await radio.press("stat-1", { heatTarget: 21.5 });
    await settled();
    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      sync: "synced",
      desired: null,
      state: { mode: "heat", heatTarget: 21.5 },
    });
  });

  it("turns off and on, its target kept", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    const off = await command(core, maya.token, thermostat, "thermostat", {
      mode: "off",
    });
    expect(off.statusCode).toBe(200);
    await settled();
    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      sync: "synced",
      state: { mode: "off", heatTarget: 20 },
    });
    expect(radio.received.at(-1)?.command).toMatchObject({
      kind: "thermostat",
      command: { mode: "off" },
    });
  });

  it("waits for both the mode and the equivalent target of a combined command", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    radio.confirms = false;
    const asked = { mode: "off", heatTarget: 21.500000000000004 };
    const answer = await command(
      core,
      maya.token,
      thermostat,
      "thermostat",
      asked,
    );
    expect(answer.statusCode).toBe(200);

    for (const report of [
      { mode: "off", heatTarget: 20, action: "idle" },
      { mode: "heat", heatTarget: 21.5, action: "heating" },
    ]) {
      await radio.press("stat-1", report);
      await settled();
      expect(await partOf(core, maya.token, thermostat)).toMatchObject({
        sync: "pending",
        desired: asked,
        observed: report,
      });
    }
    await radio.press("stat-1", {
      mode: "off",
      heatTarget: 21.5,
      action: "idle",
    });
    await settled();
    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      sync: "synced",
      desired: null,
      state: { mode: "off", heatTarget: 21.5 },
    });
  });

  it("refuses a target outside its range, off its steps or on a side it doesn't have, and sends nothing", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    for (const asked of [
      { heatTarget: 31 },
      { heatTarget: 4.5 },
      { heatTarget: 21.25 },
      { coolTarget: 24 },
      { mode: "cool" },
      { mode: "auto" },
      // The kind's shape before cooling and auto.
      { target: 21 },
    ]) {
      const answer = await command(
        core,
        maya.token,
        thermostat,
        "thermostat",
        asked,
      );
      expect(answer.statusCode).toBe(400);
    }
    const asksNothing = await command(
      core,
      maya.token,
      thermostat,
      "thermostat",
      {},
    );
    expect(asksNothing.statusCode).toBe(400);
    expect(radio.received).toEqual([]);
  });

  it("has changed when it starts heating or is set, not when its temperature ticks", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    const before = (await partOf(core, maya.token, thermostat)).changedAt;
    core.advance(minute);
    await radio.press("stat-1", { temperature: 19.8 });
    await settled();
    expect((await partOf(core, maya.token, thermostat)).changedAt).toBe(before);
    core.advance(minute);
    await radio.press("stat-1", { action: "idle" });
    await settled();
    expect((await partOf(core, maya.token, thermostat)).changedAt).toBe(
      core.now().toISOString(),
    );
    core.advance(minute);
    await radio.press("stat-1", { heatTarget: 19 });
    await settled();
    expect((await partOf(core, maya.token, thermostat)).changedAt).toBe(
      core.now().toISOString(),
    );
  });

  it("keeps whether it heated, was on, its target and its temperature in its history", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    const noon = core.now().getTime();
    core.advance(minute);
    await radio.press("stat-1", { temperature: 19.8 });
    await settled();
    core.advance(minute);
    await radio.press("stat-1", { action: "idle" });
    await settled();
    core.advance(minute);
    await radio.press("stat-1", { mode: "off" });
    await settled();
    core.advance(2 * minute);
    core.history.maintain();

    const params = new URLSearchParams({
      device: thermostat,
      capability: "thermostat",
      from: new Date(noon).toISOString(),
    });
    const recorded = (
      await get(core, `/api/history/states?${params}`, { token: maya.token })
    ).json();
    expect(
      recorded.states.map((each: { state: unknown }) => each.state),
    ).toEqual([
      first,
      { ...first, temperature: 19.8 },
      { ...first, temperature: 19.8, action: "idle" },
      { ...first, temperature: 19.8, mode: "off", action: "idle" },
    ]);

    params.set("period", "5m");
    const rolled = (
      await get(core, `/api/history/statistics?${params}`, {
        token: maya.token,
      })
    ).json();
    const start = new Date(noon).toISOString();
    expect(rolled.fields.heating).toEqual([
      { start, mean: 2 / 5, min: 0, max: 1, seconds: 300 },
    ]);
    expect(rolled.fields.cooling).toEqual([
      { start, mean: 0, min: 0, max: 0, seconds: 300 },
    ]);
    expect(rolled.fields.on).toEqual([
      { start, mean: 3 / 5, min: 0, max: 1, seconds: 300 },
    ]);
    // Its target counts only while it heated to it.
    expect(rolled.fields.heatTarget).toEqual([
      { start, mean: 20, min: 20, max: 20, seconds: 180 },
    ]);
    expect(rolled.fields.coolTarget).toEqual([]);
    expect(rolled.fields.temperature[0]).toMatchObject({
      min: 19.5,
      max: 19.8,
      seconds: 300,
    });
  });

  it("keeps its mode and target when the temperature it goes by is one it can't have", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    core.devices.report(lampAppId, {
      key: "stat-1",
      states: {
        thermostat: {
          mode: "off",
          temperature: -275.1,
          heatTarget: 24,
          coolTarget: null,
          action: "idle",
        },
      },
    });

    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      state: { mode: "off", heatTarget: 24, temperature: null, action: "idle" },
      readingError: true,
    });

    await radio.press("stat-1", { temperature: 19.8 });
    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      state: { temperature: 19.8 },
      readingError: false,
    });
  });

  it("goes on heating through a temperature it can't have", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    const say = (temperature: number) =>
      core.devices.report(lampAppId, {
        key: "stat-1",
        states: { thermostat: { ...first, temperature, action: null } },
      });
    const part = () => partOf(core, maya.token, thermostat);

    say(19.5);
    expect((await part()).state.action).toBe("heating");
    say(-275.1);
    expect(await part()).toMatchObject({
      state: { temperature: null, action: "heating" },
      readingError: true,
    });
    // Short of its 20° still, it heats on.
    say(19.8);
    expect((await part()).state.action).toBe("heating");
  });

  it("refuses a state its features rule out", async () => {
    const { core } = await thermostatCore();
    const report = (state: Record<string, unknown>) => () =>
      core.devices.report(lampAppId, {
        key: "stat-1",
        states: { thermostat: { ...first, ...state } },
      });
    expect(report({ mode: "cool", coolTarget: 24 })).toThrow(
      /thermostat state the core cannot take: it has no cool mode/,
    );
    expect(report({ coolTarget: 24 })).toThrow(/it has no cool target/);
  });

  it("is taken to heat by its temperature where it can't tell", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    const say = (temperature: number, mode = "heat") =>
      core.devices.report(lampAppId, {
        key: "stat-1",
        states: {
          thermostat: {
            mode,
            temperature,
            heatTarget: 21,
            coolTarget: null,
            action: null,
          },
        },
      });
    const action = async () =>
      (await partOf(core, maya.token, thermostat)).state.action;

    say(21);
    expect(await action()).toBe("idle");
    // Not until it is 0.3° below its target, then until it reaches it.
    say(20.8);
    expect(await action()).toBe("idle");
    say(20.7);
    expect(await action()).toBe("heating");
    say(20.9);
    expect(await action()).toBe("heating");
    say(21);
    expect(await action()).toBe("idle");
    // Turned off while it heats, it stops.
    say(20);
    expect(await action()).toBe("heating");
    say(20, "off");
    expect(await action()).toBe("idle");
  });

  it("still refuses a target beyond any temperature", async () => {
    const { core } = await thermostatCore();
    expect(() =>
      core.devices.report(lampAppId, {
        key: "stat-1",
        states: { thermostat: { ...first, heatTarget: 400 } },
      }),
    ).toThrow(/thermostat state/);
  });

  it("refuses a report in the kind's shape before cooling and auto", async () => {
    const { core } = await thermostatCore();
    expect(() =>
      core.devices.report(lampAppId, {
        key: "stat-1",
        states: {
          thermostat: { mode: "heat", target: 20, current: 19, heating: true },
        },
      }),
    ).toThrow(/thermostat state/);
  });
});

describe("a heat pump", () => {
  async function pumpCore() {
    const core = await testCore();
    const { token } = await claimed(core);
    const { id } = core.devices.register(lampAppId, heatPump);
    const report = (state: Record<string, unknown>) =>
      core.devices.report(lampAppId, {
        key: heatPump.key,
        states: {
          thermostat: {
            mode: "auto",
            temperature: 22,
            heatTarget: 20,
            coolTarget: 24,
            action: null,
            ...state,
          },
        },
      });
    report({});
    return { core, token, id, report };
  }

  it("cools in cool and keeps a range in auto, by its temperature where it can't tell", async () => {
    const { core, token, id, report } = await pumpCore();
    const action = async () => (await partOf(core, token, id)).state.action;

    expect(await action()).toBe("idle");
    report({ temperature: 24.3 });
    expect(await action()).toBe("cooling");
    report({ temperature: 24.1 });
    expect(await action()).toBe("cooling");
    report({ temperature: 24 });
    expect(await action()).toBe("idle");
    report({ temperature: 19.7 });
    expect(await action()).toBe("heating");
    // In cool it never heats.
    report({ mode: "cool", temperature: 19 });
    expect(await action()).toBe("idle");
  });

  it("takes both targets at once only the gap apart", async () => {
    const { core, token, id } = await pumpCore();
    const send = (asked: Record<string, unknown>) =>
      command(core, token, id, "thermostat", asked);

    expect((await send({ heatTarget: 22, coolTarget: 22.5 })).statusCode).toBe(
      400,
    );
    expect((await send({ heatTarget: 33 })).statusCode).toBe(400);
    expect((await send({ coolTarget: 15 })).statusCode).toBe(400);
    const range = await send({ mode: "auto", heatTarget: 21, coolTarget: 22 });
    // Taken: only no driver runs here to deliver it.
    expect(range.statusCode).toBe(503);
  });

  it("keeps when it cooled and both targets in its history", async () => {
    const { core, token, id, report } = await pumpCore();
    const noon = core.now().getTime();
    core.advance(minute);
    report({ temperature: 24.5 });
    core.advance(2 * minute);
    report({ temperature: 23.9 });
    core.advance(2 * minute);
    core.history.maintain();

    const params = new URLSearchParams({
      device: id,
      capability: "thermostat",
      from: new Date(noon).toISOString(),
      period: "5m",
    });
    const rolled = (
      await get(core, `/api/history/statistics?${params}`, { token })
    ).json();
    const start = new Date(noon).toISOString();
    expect(rolled.fields.cooling).toEqual([
      { start, mean: 2 / 5, min: 0, max: 1, seconds: 300 },
    ]);
    expect(rolled.fields.heatTarget).toEqual([
      { start, mean: 20, min: 20, max: 20, seconds: 300 },
    ]);
    expect(rolled.fields.coolTarget).toEqual([
      { start, mean: 24, min: 24, max: 24, seconds: 300 },
    ]);
  });
});

describe("an app built before cooling and auto", () => {
  it("can't register a thermostat in the shape before, while its other devices register", async () => {
    const core = await testCore();
    expect(() =>
      core.devices.register(lampAppId, {
        ...heatPump,
        capabilities: [
          {
            id: "thermostat",
            kind: "thermostat",
            features: {
              modes: ["off", "heat"],
              target: { min: 5, max: 30, step: 0.5 },
            } as never,
          },
        ],
      }),
    ).toThrow(/cannot take/);
    expect(
      core.devices.register(lampAppId, {
        key: "plug",
        name: "Plug",
        type: "plug",
        capabilities: [{ id: "power", kind: "switch" }],
      }).id,
    ).toEqual(expect.any(String));
  });
});

describe("a thermostat stored before cooling and auto", () => {
  it("is left out, with its history, until its driver registers it again", async () => {
    const { core: before, maya, thermostat } = await thermostatCore();
    // Reading its history writes what was recorded so far.
    const states = (core: TestCore) =>
      get(
        core,
        `/api/history/states?device=${thermostat}&capability=thermostat`,
        { token: maya.token },
      );
    expect((await states(before)).json().states.length).toBeGreaterThan(0);
    await before.apps.close();
    // What a build before cooling and auto left behind.
    const old = { mode: "heat", target: 20, current: 19.5, heating: true };
    before.db
      .update(deviceCapabilities)
      .set({
        features: {
          modes: ["off", "heat"],
          target: { min: 5, max: 30, step: 0.5 },
        },
        observed: old,
      })
      .where(eq(deviceCapabilities.id, "thermostat"))
      .run();
    const series = before.db
      .select({ id: historySeries.id })
      .from(historySeries)
      .where(eq(historySeries.kind, "thermostat"))
      .get()!.id;
    before.db
      .update(historyStates)
      .set({ state: old })
      .where(eq(historyStates.seriesId, series))
      .run();
    const lastOld = before.db
      .select({ at: historyStates.at })
      .from(historyStates)
      .where(eq(historyStates.seriesId, series))
      .all()
      .at(-1)!.at;
    const firstOld = before.db
      .select({ at: historyStates.at })
      .from(historyStates)
      .where(eq(historyStates.seriesId, series))
      .all()
      .at(0)!.at;
    const keptStates = before.db
      .insert(historyStates)
      .values([
        {
          seriesId: series,
          at: new Date(firstOld.getTime() - minute),
          availability: "offline",
          state: null,
        },
        {
          seriesId: series,
          at: new Date(lastOld.getTime() + minute),
          availability: "online",
          state: first,
        },
      ])
      .returning()
      .all();
    // Its roll-ups from then, the last over its last state.
    for (const [period, start] of [
      ["hour", new Date(lastOld.getTime() - 60 * minute)],
      ["5m", lastOld],
    ] as const) {
      before.db
        .insert(historyStatistics)
        .values({
          seriesId: series,
          period,
          field: "heating",
          start,
          mean: 1,
          min: 1,
          max: 1,
          seconds: period === "5m" ? 300 : 3600,
        })
        .run();
    }
    const keptStatistics = before.db
      .insert(historyStatistics)
      .values({
        seriesId: series,
        period: "5m",
        field: "heatTarget",
        start: new Date(lastOld.getTime() + 5 * minute),
        mean: 20,
        min: 20,
        max: 20,
        seconds: 300,
      })
      .returning()
      .all();
    const otherStates = before.db
      .select()
      .from(historyStates)
      .all()
      .filter((row) => row.seriesId !== series);

    const after = await testCore({ dataDir: before.dataDir });
    expect(await partOf(after, maya.token, thermostat)).toBeUndefined();
    expect((await states(after)).statusCode).toBe(404);
    // Its old history goes; unknown and current states and later roll-ups stay.
    expect(
      after.db
        .select()
        .from(historyStates)
        .where(eq(historyStates.seriesId, series))
        .all(),
    ).toEqual(keptStates);
    expect(
      after.db
        .select()
        .from(historyStatistics)
        .where(eq(historyStatistics.seriesId, series))
        .all(),
    ).toEqual(keptStatistics);
    expect(
      after.db
        .select()
        .from(historyStates)
        .all()
        .filter((row) => row.seriesId !== series),
    ).toEqual(expect.arrayContaining(otherStates));

    const lamps = await loadAppPackage(join(fixtureApps, "lamps"), "system");
    await after.startApps([
      { ...lamps, app: defineApp({ ...lamps.app, id: lampAppId }) },
    ]);
    await settled();
    await radio.press("stat-1", { temperature: 19.6 });
    await settled();

    expect(await partOf(after, maya.token, thermostat)).toMatchObject({
      features: {
        modes: ["off", "heat"],
        heat: { min: 5, max: 30, step: 0.5 },
      },
      state: { ...first, temperature: 19.6 },
    });
    // Its history holds only states in the shape it has.
    const afresh = (await states(after)).json().states;
    expect(afresh.length).toBeGreaterThan(0);
    expect(
      afresh.every(
        (each: { state: object | null }) =>
          each.state === null || "heatTarget" in each.state,
      ),
    ).toBe(true);
  });
});
