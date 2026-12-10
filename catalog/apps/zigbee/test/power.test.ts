import { afterEach, describe, expect, it, vi } from "vitest";

import { deviceEntries, type ZigbeeDeviceEntry } from "../src/devices.js";
import { capabilityMappings } from "../src/exposes.js";
import { createPowerPolls } from "../src/power-polls.js";
import { mapPower, powerStateOf, type PowerMapping } from "../src/power.js";
import type { ZigbeeExpose } from "../src/types.js";
import { meterExposes, switchExpose, zigbeeDevice } from "./fake-bridge.js";

// What a plug draws and has used (power.ts), and asking a quiet plug for it
// while it is on (power-polls.ts).

const meter: PowerMapping = {
  kind: "power",
  id: "power",
  power: { property: "power", scale: 1 },
  energy: { property: "energy", scale: 1 },
  features: { energy: true },
  readable: ["power", "energy"],
};

describe("a plug's exposes", () => {
  it("make its switch and one power part with its energy, and nothing of its voltage or current", () => {
    expect(capabilityMappings([switchExpose(), ...meterExposes()])).toEqual([
      expect.objectContaining({ kind: "switch", id: "switch" }),
      meter,
    ]);
  });

  it("say a plug that doesn't count its energy", () => {
    const [, power] = capabilityMappings([
      switchExpose(),
      ...meterExposes({ energy: false }),
    ]);
    expect(power).toEqual({
      kind: "power",
      id: "power",
      power: { property: "power", scale: 1 },
      features: { energy: false },
      readable: ["power"],
    });
  });

  it("take kW and Wh in the kind's units", () => {
    const power = mapPower({ type: "numeric", property: "power", unit: "kW" }, [
      { type: "numeric", property: "power", unit: "kW" },
      { type: "numeric", property: "energy", unit: "Wh" },
    ]);
    expect(power).toMatchObject({
      power: { scale: 1000 },
      energy: { scale: 0.001 },
      readable: [],
    });
  });

  it("leave out a power in another unit, an endpoint's own and one never published", () => {
    const exposes: ZigbeeExpose[] = [
      { type: "numeric", property: "power", unit: "VA" },
      { type: "numeric", property: "power", unit: "W", endpoint: "l1" },
      { type: "numeric", property: "power", unit: "W", access: 2 },
    ];
    for (const expose of exposes) expect(mapPower(expose)).toBeNull();
  });

  it("keep a plug a plug, and make a device that only measures unknown", () => {
    const [plug, meterOnly] = deviceEntries([
      zigbeeDevice("0x01", "plug", [switchExpose(), ...meterExposes()], {
        definition: {
          description: "Smart plug",
          exposes: [switchExpose(), ...meterExposes()],
        },
      }),
      zigbeeDevice("0x02", "meter", meterExposes()),
    ]);
    expect(plug?.registration).toMatchObject({
      type: "plug",
      capabilities: [
        { id: "switch", kind: "switch" },
        { id: "power", kind: "power", features: { energy: true } },
      ],
    });
    expect(meterOnly?.registration.type).toBe("unknown");
  });
});

describe("what a plug says it draws", () => {
  it("is its power and energy", () => {
    expect(
      powerStateOf(meter, { state: "ON", power: 42.4, energy: 3.2 }),
    ).toEqual({ power: 42.4, energy: 3.2 });
  });

  it("is in watts and kWh whatever the plug says them in", () => {
    const scaled: PowerMapping = {
      ...meter,
      power: { property: "power", scale: 1000 },
      energy: { property: "energy", scale: 0.001 },
    };
    expect(powerStateOf(scaled, { power: 0.1, energy: 1234 })).toEqual({
      power: 100,
      energy: 1.234,
    });
  });

  it("is nothing for a little noise below zero, and none for a reading it can't be", () => {
    expect(powerStateOf(meter, { power: -0.3 })).toEqual({ power: 0 });
    expect(powerStateOf(meter, { power: -40 })).toBeNull();
    expect(powerStateOf(meter, { power: 250_000 })).toBeNull();
    expect(powerStateOf(meter, { power: "high" })).toBeNull();
  });

  it("applies the five-watt noise limit after converting kW", () => {
    const scaled: PowerMapping = {
      ...meter,
      power: { property: "power", scale: 1000 },
    };
    expect(powerStateOf(scaled, { power: -0.1 })).toBeNull();
    expect(powerStateOf(scaled, { power: -0.005001 })).toBeNull();
    expect(powerStateOf(scaled, { power: -0.005 })).toEqual({ power: 0 });
    expect(powerStateOf(scaled, { power: -0.0003 })).toEqual({ power: 0 });
  });

  it("says no energy where the count is missing or below zero", () => {
    expect(powerStateOf(meter, { power: 5 })).toEqual({ power: 5 });
    expect(powerStateOf(meter, { power: 5, energy: -1 })).toEqual({ power: 5 });
  });

  it("is nothing where the message says no power", () => {
    expect(powerStateOf(meter, { state: "OFF", energy: 3 })).toBeNull();
  });
});

describe("asking a quiet plug", () => {
  afterEach(() => vi.useRealTimers());

  const plug = {
    key: "0x01",
    friendlyName: "Kettle plug",
    battery: false,
    capabilities: [meter],
  } as unknown as ZigbeeDeviceEntry;

  function polls() {
    vi.useFakeTimers();
    const asked: Record<string, string>[] = [];
    const made = createPowerPolls({
      device: (key) => (key === plug.key ? plug : undefined),
      get: async (_, payload) => {
        asked.push(payload);
      },
      log: () => undefined,
    });
    return { made, asked };
  }

  it("asks for its power and energy 30 s after it says nothing while on", () => {
    const { made, asked } = polls();
    made.heard(plug.key, { switch: true });
    vi.advanceTimersByTime(29_999);
    expect(asked).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(asked).toEqual([{ power: "", energy: "" }]);
  });

  it("asks half as often each time it answers the same, to every 4 minutes", () => {
    const { made, asked } = polls();
    made.heard(plug.key, { switch: true }, 9);
    const answer = () => made.heard(plug.key, { switch: true }, 9);
    const times: number[] = [];
    let last = 0;
    for (let second = 1; second <= 1200; second++) {
      vi.advanceTimersByTime(1000);
      if (asked.length > last) {
        last = asked.length;
        times.push(second);
        answer();
      }
    }
    expect(times).toEqual([30, 90, 210, 450, 690, 930, 1170]);
  });

  it("keeps the longer wait for messages that repeat the reading it last heard", () => {
    const { made, asked } = polls();
    made.heard(plug.key, { switch: true }, 30);
    for (let second = 0; second < 240; second += 20) {
      vi.advanceTimersByTime(20_000);
      // A message of the link's quality, with the power Zigbee2MQTT kept.
      made.heard(plug.key, {}, 30);
    }
    expect(asked).toHaveLength(3);
  });

  it("asks each 30 s again once a reading changes or a switch turns on", () => {
    const { made, asked } = polls();
    made.heard(plug.key, { switch: true }, 0);
    vi.advanceTimersByTime(30_000 + 60_000 + 120_000);
    expect(asked).toHaveLength(3);
    made.heard(plug.key, { switch: true }, 2000);
    vi.advanceTimersByTime(30_000);
    expect(asked).toHaveLength(4);

    vi.advanceTimersByTime(60_000 + 120_000);
    expect(asked).toHaveLength(6);
    made.heard(plug.key, { switch: false });
    made.heard(plug.key, { switch: true });
    vi.advanceTimersByTime(30_000);
    expect(asked).toHaveLength(7);

    // Another outlet of it turned on, while one already is.
    vi.advanceTimersByTime(60_000 + 120_000);
    expect(asked).toHaveLength(9);
    made.heard(plug.key, { switch: true, usb: true });
    vi.advanceTimersByTime(30_000);
    expect(asked).toHaveLength(10);
  });

  it("never asks one that reports its changes", () => {
    const { made, asked } = polls();
    made.heard(plug.key, { switch: true }, 30);
    for (let watts = 31; watts < 37; watts++) {
      vi.advanceTimersByTime(20_000);
      made.heard(plug.key, {}, watts);
    }
    expect(asked).toEqual([]);
  });

  it("stops asking once it is off, offline or gone, and when the app stops", () => {
    const { made, asked } = polls();
    made.heard(plug.key, { switch: true });
    made.heard(plug.key, { switch: false });
    made.heard(plug.key, {});
    vi.advanceTimersByTime(60_000);
    expect(asked).toEqual([]);

    made.heard(plug.key, { switch: true });
    made.forget(plug.key);
    vi.advanceTimersByTime(60_000);
    expect(asked).toEqual([]);

    made.heard("0x02", { switch: true });
    vi.advanceTimersByTime(60_000);
    expect(asked).toEqual([]);

    made.heard(plug.key, { switch: true });
    made.close();
    made.heard(plug.key, { switch: true });
    vi.advanceTimersByTime(60_000);
    expect(asked).toEqual([]);
  });
});
