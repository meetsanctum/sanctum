import { createDriverCore } from "@meetsanctum/app-testkit";
import { fileURLToPath } from "node:url";
import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
} from "vitest";

import { createZigbeeApp } from "../src/index.js";
import { powerOnOf } from "../src/power-on.js";
import type { ZigbeeExpose } from "../src/types.js";
import { capabilityMappings } from "../src/exposes.js";
import { FakeBridge, switchExpose, zigbeeDevice } from "./fake-bridge.js";

// A plug that stays on, a fridge's, starts on after a power cut: while the
// core lists it, its power_on_behavior is "on", and once it no longer does,
// it is put back as it was. Played by the fake bridge over a real broker.

const bridge = await FakeBridge.start();
afterAll(() => bridge.stop());
beforeEach(() => bridge.reset());

const migrationsFolder = fileURLToPath(
  new URL("../migrations", import.meta.url),
);

let made = 0;
function fresh(name: string) {
  made += 1;
  return {
    key: `0x00158d00000001${made.toString(16).padStart(2, "0")}`,
    name: `${name}_${made}`,
  };
}

const powerOnExpose = (endpoint?: string): ZigbeeExpose => ({
  type: "enum",
  name: "power_on_behavior",
  property: endpoint ? `power_on_behavior_${endpoint}` : "power_on_behavior",
  ...(endpoint ? { endpoint } : {}),
  values: ["off", "on", "toggle", "previous"],
  access: 7,
});

const plug = (key: string, name: string) =>
  zigbeeDevice(key, name, [switchExpose(), powerOnExpose()], {
    definition: {
      vendor: "Test Vendor",
      model: "Smart plug",
      description: "Smart plug",
      exposes: [switchExpose(), powerOnExpose()],
    },
  });

async function running() {
  const app = createZigbeeApp({
    answerMs: 300,
    removeMs: 300,
    reconnectWaitMs: 300,
  });
  const core = createDriverCore(app, {
    services: { zigbee2mqtt: bridge.connection },
    migrationsFolder,
  });
  await core.start();
  onTestFinished(async () => {
    await core.stop();
    core.close();
    expect(core.refused).toEqual([]);
  });
  return core;
}

// How the driver set it to start, in order.
const setTo = (name: string) =>
  bridge.received
    .filter((each) => each.topic === `${name}/set`)
    .map((each) => each.payload);

// Waits for the fake bridge to have heard what the driver set.
const sets = (
  core: Awaited<ReturnType<typeof running>>,
  name: string,
  count: number,
) => core.until(() => setTo(name).length >= count, `${count} set`);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("a plug that stays on", () => {
  it("starts on while it is listed, then as it did before", async () => {
    const core = await running();
    const { key, name } = fresh("fridge_plug");
    await bridge.add(plug(key, name), {
      state: "ON",
      power_on_behavior: "previous",
    });
    await core.until(() => core.registered.has(key), "registered");

    await core.staysOn([{ key, capabilities: ["switch"] }]);
    await sets(core, name, 1);
    expect(setTo(name)).toEqual([{ power_on_behavior: "on" }]);

    // Handed the same list again once it said so, it sets nothing.
    await wait(50);
    await core.staysOn([{ key, capabilities: ["switch"] }]);
    await wait(50);
    expect(setTo(name)).toHaveLength(1);

    await core.staysOn([]);
    await sets(core, name, 2);
    expect(setTo(name)).toEqual([
      { power_on_behavior: "on" },
      { power_on_behavior: "previous" },
    ]);
  });

  it("asks how it starts when it hasn't said", async () => {
    const { key, name } = fresh("router_plug");
    await bridge.add(plug(key, name), { state: "ON" });
    const core = await running();
    await core.until(
      () => core.latest(key, "switch")?.on === true,
      "initial read reported",
    );
    // It starts off, though it hasn't said so yet.
    bridge.stateOf(name).power_on_behavior = "off";

    await core.staysOn([{ key, capabilities: ["switch"] }]);
    expect(
      bridge.received.some(
        (each) =>
          each.topic === `${name}/get` &&
          JSON.stringify(each.payload) === '{"power_on_behavior":""}',
      ),
    ).toBe(true);
    await core.staysOn([]);
    await sets(core, name, 2);
    expect(setTo(name)).toEqual([
      { power_on_behavior: "on" },
      { power_on_behavior: "off" },
    ]);
  });

  it("restores how it started before the driver restarted", async () => {
    const { key, name } = fresh("fridge_plug");
    await bridge.add(plug(key, name), {
      state: "ON",
      power_on_behavior: "previous",
    });
    const core = await running();
    await core.staysOn([{ key, capabilities: ["switch"] }]);
    expect(bridge.stateOf(name).power_on_behavior).toBe("on");

    await core.stop();
    await core.start();
    await core.staysOn([{ key, capabilities: ["switch"] }]);
    await core.staysOn([]);

    expect(bridge.stateOf(name).power_on_behavior).toBe("previous");
    expect(setTo(name).at(-1)).toEqual({ power_on_behavior: "previous" });
  });

  it("retries restoration when the plug answers again", async () => {
    const { key, name } = fresh("fridge_plug");
    await bridge.add(plug(key, name), {
      state: "ON",
      power_on_behavior: "previous",
    });
    const core = await running();
    await core.staysOn([{ key, capabilities: ["switch"] }]);
    await bridge.unplug(name);

    await expect(core.staysOn([])).rejects.toThrow(name);
    expect(bridge.stateOf(name).power_on_behavior).toBe("on");

    await bridge.add(plug(key, name), {
      state: "ON",
      power_on_behavior: "on",
    });
    await core.staysOn([]);
    expect(bridge.stateOf(name).power_on_behavior).toBe("previous");
    expect(setTo(name)).toEqual([
      { power_on_behavior: "on" },
      { power_on_behavior: "previous" },
      { power_on_behavior: "previous" },
    ]);
  });

  it("is left as it is while it can't say how it starts", async () => {
    const core = await running();
    const { key, name } = fresh("freezer_plug");
    await bridge.add(plug(key, name), { state: "ON" });
    await core.until(() => core.registered.has(key), "registered");
    await bridge.unplug(name);

    await expect(
      core.staysOn([{ key, capabilities: ["switch"] }]),
    ).rejects.toThrow(name);
    await wait(50);
    expect(setTo(name)).toEqual([]);
  });

  it("needs nothing set when it already starts on", async () => {
    const core = await running();
    const { key, name } = fresh("nas_plug");
    await bridge.add(plug(key, name), {
      state: "ON",
      power_on_behavior: "on",
    });
    await core.until(() => core.registered.has(key), "registered");

    await core.staysOn([{ key, capabilities: ["switch"] }]);
    await core.staysOn([]);
    await wait(50);
    expect(setTo(name)).toEqual([]);
  });
});

describe("how each switch starts", () => {
  const mapped = (exposes: ZigbeeExpose[]) =>
    powerOnOf(exposes, capabilityMappings(exposes));

  it("is its endpoint's own setting, else the device's", () => {
    expect(
      mapped([
        switchExpose("l1"),
        switchExpose("l2"),
        powerOnExpose("l1"),
        powerOnExpose(),
      ]),
    ).toEqual({ l1: "power_on_behavior_l1", l2: "power_on_behavior" });
  });

  it("is none where it can't be set to on, or read back", () => {
    expect(
      mapped([switchExpose(), { ...powerOnExpose(), values: ["off"] }]),
    ).toEqual({});
    expect(mapped([switchExpose(), { ...powerOnExpose(), access: 2 }])).toEqual(
      {},
    );
    expect(mapped([switchExpose()])).toEqual({});
  });
});
