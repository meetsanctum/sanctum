import { describe, expect, expectTypeOf, it } from "vitest";

import {
  capabilityRegistration,
  controlPermission,
  deviceCategoryOf,
  deviceRegistration,
  deviceTypeOf,
  deviceWords,
  historyFields,
  permissionWords,
  readPermission,
  takesTarget,
  thermostat,
  type ThermostatCommand,
  type ThermostatFeatures,
  type ThermostatState,
  withHeatingWorkedOut,
} from "../src/index.js";

// A wall thermostat that can be off, from 5° to 30° in half degrees, and a
// radiator valve that always heats, from 4° to 28° in whole degrees.
const wall = thermostat.features.parse({
  modes: ["off", "heat"],
  target: { min: 5, max: 30, step: 0.5 },
});
const valve = thermostat.features.parse({
  modes: ["heat"],
  target: { min: 4, max: 28, step: 1 },
});

describe("a thermostat's features", () => {
  it("name each mode once, and always heat", () => {
    const target = { min: 5, max: 30, step: 0.5 };
    expect(
      thermostat.features.safeParse({ modes: ["heat", "heat"], target })
        .success,
    ).toBe(false);
    expect(
      thermostat.features.safeParse({ modes: ["off"], target }).success,
    ).toBe(false);
    expect(thermostat.features.safeParse({ modes: [], target }).success).toBe(
      false,
    );
    expect(
      thermostat.features.safeParse({ modes: ["cool", "heat"], target })
        .success,
    ).toBe(false);
  });

  it("say the targets it takes, a range with a step", () => {
    const modes = ["heat"];
    expect(
      thermostat.features.safeParse({
        modes,
        target: { min: 30, max: 5, step: 1 },
      }).success,
    ).toBe(false);
    expect(
      thermostat.features.safeParse({
        modes,
        target: { min: 5, max: 30, step: 0 },
      }).success,
    ).toBe(false);
    expect(thermostat.features.safeParse({ modes }).success).toBe(false);
  });
});

describe("a thermostat's state", () => {
  it("says its mode, its target, the temperature it goes by and whether it heats", () => {
    const state = { mode: "heat", target: 21, current: 17.5, heating: true };
    expect(thermostat.state.parse(state)).toEqual(state);
  });

  it("says plainly when it measures nothing or can't tell whether it heats", () => {
    expect(
      thermostat.state.safeParse({
        mode: "off",
        target: 21,
        current: null,
        heating: null,
      }).success,
    ).toBe(true);
    expect(
      thermostat.state.safeParse({ mode: "heat", target: 21 }).success,
    ).toBe(false);
  });

  it("is in degrees Celsius, within what any home could read", () => {
    const state = { mode: "heat", target: 21, heating: false };
    expect(thermostat.state.safeParse({ ...state, current: -12 }).success).toBe(
      true,
    );
    expect(thermostat.state.safeParse({ ...state, current: 451 }).success).toBe(
      false,
    );
  });
});

describe("a thermostat's commands", () => {
  it("set a mode, a target or both, and ask for something", () => {
    expect(thermostat.command.parse({ target: 21.5 })).toEqual({
      target: 21.5,
    });
    expect(thermostat.command.parse({ mode: "heat", target: 21 })).toEqual({
      mode: "heat",
      target: 21,
    });
    expect(thermostat.command.safeParse({}).success).toBe(false);
    expect(thermostat.command.safeParse({ target: "warmer" }).success).toBe(
      false,
    );
  });

  it("ask its report for what they set", () => {
    expect(thermostat.desired({ target: 21 })).toEqual({ target: 21 });
    expect(thermostat.desired({ mode: "off" })).toEqual({ mode: "off" });
    expect(thermostat.desired({ mode: "heat", target: 19 })).toEqual({
      mode: "heat",
      target: 19,
    });
  });

  it("are carried out only where the thermostat can", () => {
    const can = (features: ThermostatFeatures, command: ThermostatCommand) =>
      thermostat.supports(features, command);
    expect(can(wall, { mode: "off" })).toBe(true);
    expect(can(valve, { mode: "off" })).toBe(false);
    expect(can(valve, { mode: "heat" })).toBe(true);
    // Within its range and on its steps.
    expect(can(wall, { target: 21.5 })).toBe(true);
    expect(can(wall, { target: 5 })).toBe(true);
    expect(can(wall, { target: 30 })).toBe(true);
    expect(can(wall, { target: 30.5 })).toBe(false);
    expect(can(wall, { target: 21.25 })).toBe(false);
    expect(can(valve, { target: 21.5 })).toBe(false);
    expect(can(valve, { target: 3 })).toBe(false);
    // Both at once only where both are.
    expect(can(valve, { mode: "off", target: 21 })).toBe(false);
  });

  it("take steps that don't divide evenly in binary", () => {
    const range = { min: 5, max: 30, step: 0.1 };
    expect(takesTarget(range, 21.3)).toBe(true);
    expect(takesTarget(range, 21.35)).toBe(false);
  });

  it("are typed by the kind", () => {
    expectTypeOf(thermostat.desired({ target: 21 })).toEqualTypeOf<
      Partial<ThermostatState>
    >();
  });
});

describe("where a thermostat is", () => {
  it("registers with its features, which have no default", () => {
    const features = {
      modes: ["off", "heat"],
      target: { min: 5, max: 30, step: 0.5 },
    };
    expect(
      capabilityRegistration.parse({
        id: "thermostat",
        kind: "thermostat",
        features,
      }),
    ).toEqual({ id: "thermostat", kind: "thermostat", features });
    expect(
      capabilityRegistration.safeParse({ id: "thermostat", kind: "thermostat" })
        .success,
    ).toBe(false);
  });

  it("is a thermostat, even with its relay and its sensors", () => {
    expect(deviceTypeOf(["thermostat"])).toBe("thermostat");
    expect(deviceTypeOf(["sensor", "switch", "thermostat"])).toBe("thermostat");
    expect(
      deviceRegistration.safeParse({
        key: "display",
        name: "Wall Display",
        type: "thermostat",
        capabilities: [
          { id: "thermostat", kind: "thermostat", features: wall },
          {
            id: "temperature",
            kind: "sensor",
            features: { measures: "temperature" },
          },
        ],
      }).success,
    ).toBe(true);
  });

  it("is called a thermostat, in German der Thermostat", () => {
    expect(deviceWords("en", "thermostat")).toEqual({
      title: "Thermostat",
      noun: "thermostat",
    });
    expect(deviceWords("de", "thermostat").noun).toEqual({
      singular: "Thermostat",
      gender: "masculine",
      plural: "Thermostate",
    });
  });

  it("shows under Environment, keeps whether it heated, was on, its target and temperature, and has its own permissions", () => {
    expect(deviceCategoryOf("thermostat")?.id).toBe("environment");
    expect(historyFields.thermostat).toEqual([
      "heating",
      "on",
      "target",
      "current",
    ]);
    expect(permissionWords("en", readPermission("thermostat"))?.title).toBe(
      "See your thermostats",
    );
    expect(permissionWords("de", controlPermission("thermostat"))?.title).toBe(
      "Deine Thermostate steuern",
    );
  });
});

describe("whether a thermostat that can't tell heats", () => {
  const at = (current: number | null, before: unknown = null) =>
    withHeatingWorkedOut(
      { mode: "heat", target: 21, current, heating: null },
      before,
    ).heating;

  it("heats once its temperature is 0.3° below its target", () => {
    expect(at(20.8)).toBe(false);
    expect(at(20.7)).toBe(true);
    expect(at(18)).toBe(true);
  });

  it("goes on heating until it reaches its target", () => {
    const heating = { mode: "heat", target: 21, current: 20.7, heating: true };
    expect(at(20.9, heating)).toBe(true);
    expect(at(21, heating)).toBe(false);
    expect(at(20.9, { ...heating, heating: false })).toBe(false);
  });

  it("is left as it was said by one that can tell or measures nothing", () => {
    const said: ThermostatState = {
      mode: "heat",
      target: 21,
      current: 18,
      heating: false,
    };
    expect(withHeatingWorkedOut(said, null)).toBe(said);
    expect(at(null)).toBeNull();
  });

  it("isn't heating once it is off, whatever it measures", () => {
    const heating = { mode: "heat", target: 21, current: 20, heating: true };
    for (const current of [20, null]) {
      expect(
        withHeatingWorkedOut(
          { mode: "off", target: 21, current, heating: null },
          heating,
        ).heating,
      ).toBe(false);
    }
  });
});
