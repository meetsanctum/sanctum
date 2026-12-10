import { createDriverCore } from "@meetsanctum/app-testkit";
import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
} from "vitest";

import { createZigbeeApp } from "../src/index.js";
import {
  meterExposes,
  FakeBridge,
  switchExpose,
  zigbeeDevice,
} from "./fake-bridge.js";

// A plug that measures against Zigbee2MQTT, played by the fake bridge
// over a real broker: its power part, what it reports, and asking it what it
// draws while it is on and quiet, here every 150 ms rather than 30 s.

const bridge = await FakeBridge.start();
afterAll(() => bridge.stop());
beforeEach(() => bridge.reset());

let made = 0;
function fresh(name: string) {
  made += 1;
  return {
    key: `0x00158d00000000${made.toString(16).padStart(2, "0")}`,
    name: `${name}_${made}`,
  };
}

const pollMs = 150;

async function running() {
  const app = createZigbeeApp({
    answerMs: 300,
    removeMs: 300,
    reconnectWaitMs: 300,
    powerPollMs: pollMs,
  });
  const core = createDriverCore(app, {
    services: { zigbee2mqtt: bridge.connection },
  });
  await core.start();
  onTestFinished(async () => {
    await core.stop();
    expect(core.refused).toEqual([]);
  });
  return core;
}

const plug = (key: string, name: string, energy = true) =>
  zigbeeDevice(key, name, [switchExpose(), ...meterExposes({ energy })], {
    definition: {
      vendor: "Test Vendor",
      model: "Smart plug",
      description: "Smart plug",
      exposes: [switchExpose(), ...meterExposes({ energy })],
    },
  });

// The reads of what it draws it was asked for.
const asked = (name: string) =>
  bridge.received.filter(
    (each) =>
      each.topic === `${name}/get` &&
      JSON.stringify(each.payload) ===
        JSON.stringify({ power: "", energy: "" }),
  );

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("a plug that measures", () => {
  it("is registered with its power part and reports what it draws", async () => {
    const core = await running();
    const { key, name } = fresh("kettle_plug");
    await bridge.add(plug(key, name), {
      state: "OFF",
      power: 0,
      energy: 12.5,
      voltage: 230,
    });
    await core.until(() => !!core.latest(key, "power"), "reported");
    expect(core.registered.get(key)).toMatchObject({
      type: "plug",
      capabilities: [
        { id: "switch", kind: "switch" },
        { id: "power", kind: "power", features: { energy: true } },
      ],
    });
    expect(core.latest(key, "power")).toEqual({ power: 0, energy: 12.5 });

    await bridge.say(name, { state: "ON", power: 2050.4, energy: 12.6 });
    await core.until(
      () => core.latest(key, "power")?.power === 2050.4,
      "drawing",
    );
    expect(core.reports.at(-1)?.states).toEqual({
      switch: { on: true },
      power: { power: 2050.4, energy: 12.6 },
    });
  });

  it("is asked what it draws while it is on and says nothing", async () => {
    const core = await running();
    const { key, name } = fresh("quiet_plug");
    await bridge.add(plug(key, name), { state: "OFF", power: 0, energy: 1 });
    await core.until(() => !!core.latest(key, "power"), "reported");
    await wait(pollMs * 3);
    expect(asked(name)).toEqual([]);

    await bridge.say(name, { state: "ON" });
    await core.until(() => asked(name).length >= 2, "asked twice");

    await bridge.say(name, { state: "OFF" });
    const after = asked(name).length;
    await wait(pollMs * 3);
    expect(asked(name).length).toBeLessThanOrEqual(after + 1);
  });

  it("is not asked once it is offline", async () => {
    const core = await running();
    const { key, name } = fresh("unplugged_plug");
    await bridge.add(plug(key, name), { state: "ON", power: 30, energy: 1 });
    await core.until(() => !!core.latest(key, "power"), "reported");
    await bridge.unplug(name);
    await core.until(
      () => core.reports.at(-1)?.availability === "offline",
      "offline",
    );
    const before = asked(name).length;
    await wait(pollMs * 3);
    expect(asked(name).length).toBe(before);
  });

  it("is asked again once it is back online, though it says nothing", async () => {
    const core = await running();
    const { key, name } = fresh("replugged_plug");
    await bridge.add(plug(key, name), { state: "ON", power: 30, energy: 1 });
    await core.until(() => !!core.latest(key, "power"), "reported");
    await bridge.unplug(name);
    await core.until(
      () => core.reports.at(-1)?.availability === "offline",
      "offline",
    );
    const before = asked(name).length;

    await bridge.replug(name);
    await core.until(() => asked(name).length > before, "asked again");
    expect(core.reports.at(-1)?.availability).toBe("online");
  });
});
