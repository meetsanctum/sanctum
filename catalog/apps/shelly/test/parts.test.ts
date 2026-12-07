import { describe, expect, it } from "vitest";

import { componentsOf, type Snapshot } from "../src/connection.js";
import { modelName, typeOf } from "../src/models.js";
import { callsOf, partsOf, registrationOf } from "../src/parts.js";
import { recording } from "./fake-shelly.js";

// What the home's own Shellys become in Sanctum, read from their
// recordings: a Wall Display a thermostat with the room's temperature,
// humidity and light level, its relay left to the thermostat; a Plus 1 a
// switch; a Pro 3EM nothing Sanctum can use yet.

function snapshotOf(name: string): Snapshot {
  const recorded = recording(name);
  return {
    info: recorded.deviceInfo,
    config: componentsOf(recorded.config),
    status: componentsOf(recorded.status),
  };
}

const stateOf = (snapshot: Snapshot, id: string) =>
  partsOf(snapshot).find((part) => part.capability.id === id)?.state;

describe("a Wall Display", () => {
  const display = snapshotOf("wall-display-heating");

  it("is a thermostat heating to its target, by the room's temperature", () => {
    expect(registrationOf("display", display)).toEqual({
      key: "display",
      name: "Shelly Wall Display",
      manufacturer: "Shelly",
      model: "Wall Display",
      type: "thermostat",
      capabilities: [
        {
          id: "thermostat",
          kind: "thermostat",
          features: {
            modes: ["off", "heat"],
            heat: { min: 5, max: 35, step: 0.5 },
          },
        },
        {
          id: "humidity",
          kind: "sensor",
          features: { measures: "humidity" },
        },
        {
          id: "illuminance",
          kind: "sensor",
          features: { measures: "illuminance" },
        },
        {
          id: "temperature",
          kind: "sensor",
          features: { measures: "temperature" },
        },
      ],
      firmware: { version: "2.8.5", updatable: false },
    });
    expect(stateOf(display, "thermostat")).toEqual({
      mode: "heat",
      temperature: 18.5,
      heatTarget: 20,
      coolTarget: null,
      action: "heating",
    });
    expect(stateOf(display, "temperature")).toEqual({ value: 18.5 });
    expect(stateOf(display, "humidity")).toEqual({ value: 49 });
    expect(stateOf(display, "illuminance")).toEqual({ value: 2 });
  });

  it("is off and not heating with its thermostat switched off", () => {
    const off = structuredClone(display);
    off.status["thermostat:0"] = {
      ...off.status["thermostat:0"],
      enable: false,
      output: false,
    };
    expect(stateOf(off, "thermostat")).toMatchObject({
      mode: "off",
      heatTarget: 20,
      action: "idle",
    });
  });

  it("says nothing of heating where it doesn't say, nor of a broken sensor", () => {
    const unsure = structuredClone(display);
    delete unsure.status["thermostat:0"]!.output;
    unsure.status["thermostat:0"]!.current_C = null;
    unsure.status["temperature:0"]!.tC = null;
    expect(stateOf(unsure, "thermostat")).toMatchObject({
      temperature: null,
      action: null,
    });
    expect(stateOf(unsure, "temperature")).toBeNull();
  });

  it("has its relay as a switch once no thermostat drives it", () => {
    const free = structuredClone(display);
    free.status.sys = {
      ...free.status.sys,
      relay_in_thermostat: false,
      relays_in_thermostat: [],
    };
    delete free.config["thermostat:0"];
    delete free.status["thermostat:0"];
    const registration = registrationOf("display", free);
    expect(registration.type).toBe("switch");
    expect(registration.capabilities.map((each) => each.id)).toEqual([
      "humidity",
      "illuminance",
      "temperature",
      "switch",
    ]);
    expect(stateOf(free, "switch")).toEqual({ on: true });
  });

  it.each([true, false])(
    "hides only a local actuator's relay (local: %s)",
    (local) => {
      const snapshot = structuredClone(display);
      snapshot.status.sys = { relays_in_thermostat: [] };
      const id = local ? String(snapshot.info.id) : "shellyplus1-another";
      snapshot.config["thermostat:0"]!.actuator =
        `shelly://${id.toLowerCase()}/c/switch:0`;
      expect(
        partsOf(snapshot).some((part) => part.capability.id === "switch"),
      ).toBe(!local);
    },
  );

  it("leaves out a thermostat that cools", () => {
    const cooling = structuredClone(display);
    cooling.config["thermostat:0"]!.type = "cooling";
    expect(registrationOf("display", cooling).type).toBe("sensor");
  });

  it("takes its name from its own setup", () => {
    const named = structuredClone(display);
    named.config.sys!.device = { ...named.config.sys!.device!, name: "Office" };
    expect(registrationOf("display", named).name).toBe("Office");
  });
});

describe("a Plus 1", () => {
  const relay = snapshotOf("plus-1");

  it("is a switch, its own temperature no sensor", () => {
    expect(registrationOf("relay", relay)).toMatchObject({
      name: "Shelly Plus 1",
      model: "Plus 1",
      type: "switch",
      capabilities: [{ id: "switch", kind: "switch" }],
    });
    expect(stateOf(relay, "switch")).toEqual({ on: false });
  });
});

describe("a Plus Plug S", () => {
  it("is a plug with a switch", () => {
    const plug = snapshotOf("plus-1");
    plug.info.app = "PlusPlugS";
    expect(registrationOf("plug", plug)).toMatchObject({
      model: "Plus Plug S",
      type: "plug",
      capabilities: [{ id: "switch", kind: "switch" }],
    });
  });

  it("needs a switch and no light to be a plug", () => {
    const plug = snapshotOf("plus-1");
    plug.info.app = "PlusPlugS";
    expect(registrationOf("plug", plug, []).type).toBe("unknown");
    expect(
      registrationOf("plug", plug, [
        ...partsOf(plug),
        {
          capability: { id: "light", kind: "light" },
          component: "light:0",
          state: null,
        },
      ]).type,
    ).toBe("light");
  });
});

describe("a Pro 3EM", () => {
  it("is a device Sanctum can't use yet, its own temperature no sensor", () => {
    expect(registrationOf("meter", snapshotOf("pro-3em"))).toMatchObject({
      name: "Shelly Pro 3EM",
      type: "unknown",
      capabilities: [],
    });
  });
});

describe("a command", () => {
  const [thermostat] = partsOf(snapshotOf("wall-display"));
  const [relay] = partsOf(snapshotOf("plus-1"));

  it("sets a thermostat's mode and target through its setup", () => {
    expect(callsOf(thermostat!, { mode: "off" })?.send).toEqual({
      method: "Thermostat.SetConfig",
      params: { id: 0, config: { enable: false } },
    });
    expect(callsOf(thermostat!, { mode: "heat", heatTarget: 21.5 })).toEqual({
      send: {
        method: "Thermostat.SetConfig",
        params: { id: 0, config: { enable: true, target_C: 21.5 } },
      },
      read: { method: "Thermostat.GetStatus", params: { id: 0 } },
    });
  });

  it("switches a relay", () => {
    expect(callsOf(relay!, { on: true })).toEqual({
      send: { method: "Switch.Set", params: { id: 0, on: true } },
      read: { method: "Switch.GetStatus", params: { id: 0 } },
    });
  });
});

describe("a model's name", () => {
  it.each([
    ["WallDisplayV2", "Wall Display", "thermostat"],
    ["WallDisplay", "Wall Display", "thermostat"],
    ["Plus1", "Plus 1", "switch"],
    ["Pro2PM", "Pro 2PM", null],
    ["Plus2PM", "Plus 2PM", null],
    ["Plus2PMG3", "Plus 2PM G3", null],
    ["Plus1PM", "Plus 1PM", "switch"],
    ["Pro3", "Pro 3", "switch"],
    ["PlusPlugS", "Plus Plug S", "plug"],
    ["Mini1PMG3", "Mini 1PM G3", "switch"],
    ["Pro3EM", "Pro 3EM", null],
    ["PlusHT", "Plus HT", null],
  ])("of %s is %s", (app, name, type) => {
    expect(modelName(app)).toBe(name);
    expect(typeOf(app)).toBe(type);
  });
});
