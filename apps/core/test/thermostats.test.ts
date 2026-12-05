import { describe, expect, it } from "vitest";

import { command, lampsCore, radio, settled } from "./devices-support.js";
import { get, type TestCore } from "./support.js";

// Thermostats: a heating control is a `thermostat` capability, with its
// mode, its target, the temperature it goes by and whether it heats. A
// command for a mode or a target waits for the thermostat's report. It has
// changed when it is turned on or off, set to another target, or starts or
// stops heating, not with each tick of its temperature, which history
// still keeps.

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
    .capabilities.find((each: { kind: string }) => each.kind === "thermostat");
}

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
            target: { min: 5, max: 30, step: 0.5 },
          },
          state: { mode: "heat", target: 20, current: 19.5, heating: true },
          sync: "synced",
        },
      ],
    });
  });

  it("waits for its report to confirm a target", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    radio.confirms = false;
    const answer = await command(core, maya.token, thermostat, "thermostat", {
      target: 21.5,
    });

    expect(answer.statusCode).toBe(200);
    expect(answer.json()).toMatchObject({
      sync: "pending",
      desired: { target: 21.5 },
      state: { target: 21.5 },
    });
    // A tick of its temperature confirms nothing.
    await radio.press("stat-1", { target: 20, current: 19.6 });
    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      sync: "pending",
      desired: { target: 21.5 },
    });
    await radio.press("stat-1", { target: 21.5 });
    await settled();
    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      sync: "synced",
      desired: null,
      state: { mode: "heat", target: 21.5 },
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
      state: { mode: "off", target: 20 },
    });
    expect(radio.received.at(-1)?.command).toMatchObject({
      kind: "thermostat",
      command: { mode: "off" },
    });
  });

  it("waits for both the mode and the equivalent target of a combined command", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    radio.confirms = false;
    const asked = { mode: "off", target: 21.500000000000004 };
    const answer = await command(
      core,
      maya.token,
      thermostat,
      "thermostat",
      asked,
    );
    expect(answer.statusCode).toBe(200);

    for (const report of [
      { mode: "off", target: 20, heating: false },
      { mode: "heat", target: 21.5, heating: true },
    ]) {
      await radio.press("stat-1", report);
      await settled();
      expect(await partOf(core, maya.token, thermostat)).toMatchObject({
        sync: "pending",
        desired: asked,
        observed: report,
      });
    }
    await radio.press("stat-1", { mode: "off", target: 21.5, heating: false });
    await settled();
    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      sync: "synced",
      desired: null,
      state: { mode: "off", target: 21.5 },
    });
  });

  it("refuses a target outside its range or off its steps, and sends nothing", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    for (const target of [31, 4.5, 21.25]) {
      const answer = await command(core, maya.token, thermostat, "thermostat", {
        target,
      });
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
    const first = (await partOf(core, maya.token, thermostat)).changedAt;
    core.advance(minute);
    await radio.press("stat-1", { current: 19.8 });
    await settled();
    expect((await partOf(core, maya.token, thermostat)).changedAt).toBe(first);
    core.advance(minute);
    await radio.press("stat-1", { heating: false });
    await settled();
    expect((await partOf(core, maya.token, thermostat)).changedAt).toBe(
      core.now().toISOString(),
    );
    core.advance(minute);
    await radio.press("stat-1", { target: 19 });
    await settled();
    expect((await partOf(core, maya.token, thermostat)).changedAt).toBe(
      core.now().toISOString(),
    );
  });

  it("keeps whether it heated, was on, its target and its temperature in its history", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    const noon = core.now().getTime();
    core.advance(minute);
    await radio.press("stat-1", { current: 19.8 });
    await settled();
    core.advance(minute);
    await radio.press("stat-1", { heating: false });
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
      { mode: "heat", target: 20, current: 19.5, heating: true },
      { mode: "heat", target: 20, current: 19.8, heating: true },
      { mode: "heat", target: 20, current: 19.8, heating: false },
      { mode: "off", target: 20, current: 19.8, heating: false },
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
    expect(rolled.fields.on).toEqual([
      { start, mean: 3 / 5, min: 0, max: 1, seconds: 300 },
    ]);
    // Its target counts only while it was on.
    expect(rolled.fields.target).toEqual([
      { start, mean: 20, min: 20, max: 20, seconds: 180 },
    ]);
    expect(rolled.fields.current[0]).toMatchObject({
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
          target: 24,
          current: -275.1,
          heating: false,
        },
      },
    });

    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      state: { mode: "off", target: 24, current: null, heating: false },
      readingError: true,
    });

    await radio.press("stat-1", { current: 19.8 });
    expect(await partOf(core, maya.token, thermostat)).toMatchObject({
      state: { current: 19.8 },
      readingError: false,
    });
  });

  it("is taken to heat by its temperature where it can't tell", async () => {
    const { core, maya, thermostat } = await thermostatCore();
    const say = (current: number) =>
      core.devices.report(lampAppId, {
        key: "stat-1",
        states: {
          thermostat: { mode: "heat", target: 21, current, heating: null },
        },
      });
    const heating = async () =>
      (await partOf(core, maya.token, thermostat)).state.heating;

    say(21);
    expect(await heating()).toBe(false);
    // Not until it is 0.3° below its target, then until it reaches it.
    say(20.8);
    expect(await heating()).toBe(false);
    say(20.7);
    expect(await heating()).toBe(true);
    say(20.9);
    expect(await heating()).toBe(true);
    say(21);
    expect(await heating()).toBe(false);
    // Turned off while it heats, it stops.
    say(20);
    expect(await heating()).toBe(true);
    core.devices.report(lampAppId, {
      key: "stat-1",
      states: {
        thermostat: { mode: "off", target: 21, current: 20, heating: null },
      },
    });
    expect(await heating()).toBe(false);
  });

  it("still refuses a target beyond any temperature", async () => {
    const { core } = await thermostatCore();
    expect(() =>
      core.devices.report(lampAppId, {
        key: "stat-1",
        states: {
          thermostat: { mode: "heat", target: 400, current: 20, heating: true },
        },
      }),
    ).toThrow(/thermostat state/);
  });

  it("refuses a report the kind has no shape for", async () => {
    const { core } = await thermostatCore();
    expect(() =>
      core.devices.report(lampAppId, {
        key: "stat-1",
        states: { thermostat: { mode: "cool", target: 20 } },
      }),
    ).toThrow(/thermostat state/);
  });
});
