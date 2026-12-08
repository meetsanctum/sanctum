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
  targetsOf,
  thermostat,
  thermostatStateProblem,
  usesSide,
  withActionWorkedOut,
  type ThermostatCommand,
  type ThermostatFeatures,
  type ThermostatState,
} from "../src/index.js";

// A wall thermostat that heats and can be off, from 5° to 30° in half
// degrees; a radiator valve that always heats, from 4° to 28° in whole
// degrees; an air conditioner that cools and can be off; and a heat pump
// with every mode, a heating range of 7° to 30°, a cooling range of 16° to
// 32° and a 2.5° gap, ranges that differ by side as Matter's do.
const wall = thermostat.features.parse({
  modes: ["off", "heat"],
  heat: { min: 5, max: 30, step: 0.5 },
});
const valve = thermostat.features.parse({
  modes: ["heat"],
  heat: { min: 4, max: 28, step: 1 },
});
const conditioner = thermostat.features.parse({
  modes: ["off", "cool"],
  cool: { min: 16, max: 30, step: 0.5 },
});
const heatPump = thermostat.features.parse({
  modes: ["off", "heat", "cool", "auto"],
  heat: { min: 7, max: 30, step: 0.5 },
  cool: { min: 16, max: 32, step: 0.5 },
  gap: 2.5,
});

const takes = (features: unknown) =>
  thermostat.features.safeParse(features).success;

describe("a thermostat's features", () => {
  const heat = { min: 5, max: 30, step: 0.5 };
  const cool = { min: 16, max: 30, step: 0.5 };

  it("name each mode once, and heat or cool", () => {
    expect(takes({ modes: ["heat", "heat"], heat })).toBe(false);
    expect(takes({ modes: ["off"] })).toBe(false);
    expect(takes({ modes: [] })).toBe(false);
    expect(takes({ modes: ["dry"], heat })).toBe(false);
    expect(takes({ modes: ["cool"], cool })).toBe(true);
  });

  it("say each side's targets, a range with a step, where a mode uses it", () => {
    expect(takes({ modes: ["heat"] })).toBe(false);
    expect(takes({ modes: ["heat"], cool })).toBe(false);
    expect(takes({ modes: ["heat"], heat, cool })).toBe(false);
    expect(takes({ modes: ["cool"], heat })).toBe(false);
    expect(takes({ modes: ["heat"], heat: { min: 30, max: 5, step: 1 } })).toBe(
      false,
    );
    expect(takes({ modes: ["heat"], heat: { min: 5, max: 30, step: 0 } })).toBe(
      false,
    );
  });

  it("give auto both sides and the gap between them", () => {
    expect(takes({ modes: ["auto"], heat, cool, gap: 2 })).toBe(true);
    expect(takes({ modes: ["auto"], heat, cool })).toBe(false);
    expect(takes({ modes: ["auto"], heat, gap: 2 })).toBe(false);
    expect(takes({ modes: ["heat", "cool"], heat, cool })).toBe(true);
  });

  it("don't take the shape before cooling", () => {
    expect(takes({ modes: ["off", "heat"], target: heat })).toBe(false);
  });
});

describe("a thermostat's state", () => {
  it("says its mode, the temperature it goes by, its targets and what it does", () => {
    const state = {
      mode: "auto",
      temperature: 25.5,
      heatTarget: 20,
      coolTarget: 24,
      action: "cooling",
    };
    expect(thermostat.state.parse(state)).toEqual(state);
  });

  it("says plainly when it measures nothing, lacks a side or can't tell what it does", () => {
    expect(
      thermostat.state.safeParse({
        mode: "off",
        temperature: null,
        heatTarget: 21,
        coolTarget: null,
        action: null,
      }).success,
    ).toBe(true);
    expect(
      thermostat.state.safeParse({ mode: "heat", heatTarget: 21 }).success,
    ).toBe(false);
  });

  it.each(["heat", "cool", "auto"] as const)(
    "requires the targets used in %s mode",
    (mode) => {
      const state = {
        mode,
        temperature: 20,
        heatTarget: 21,
        coolTarget: 24,
        action: null,
      };
      for (const side of ["heat", "cool"] as const) {
        const field = side === "heat" ? "heatTarget" : "coolTarget";
        expect(
          thermostat.state.safeParse({ ...state, [field]: null }).success,
        ).toBe(!usesSide(mode, side));
      }
    },
  );

  it("doesn't take the shape before cooling", () => {
    expect(
      thermostat.state.safeParse({
        mode: "heat",
        target: 21,
        current: 17.5,
        heating: true,
      }).success,
    ).toBe(false);
  });

  it("is in degrees Celsius, within what any home could read", () => {
    const state = {
      mode: "heat",
      heatTarget: 21,
      coolTarget: null,
      action: "idle",
    };
    expect(
      thermostat.state.safeParse({ ...state, temperature: -12 }).success,
    ).toBe(true);
    expect(
      thermostat.state.safeParse({ ...state, temperature: 451 }).success,
    ).toBe(false);
  });
});

describe("a thermostat's commands", () => {
  it("set a mode, targets or both, and ask for something", () => {
    expect(thermostat.command.parse({ heatTarget: 21.5 })).toEqual({
      heatTarget: 21.5,
    });
    expect(
      thermostat.command.parse({
        mode: "auto",
        heatTarget: 20,
        coolTarget: 24,
      }),
    ).toEqual({ mode: "auto", heatTarget: 20, coolTarget: 24 });
    expect(thermostat.command.safeParse({}).success).toBe(false);
    expect(thermostat.command.safeParse({ target: 21 }).success).toBe(false);
    expect(thermostat.command.safeParse({ heatTarget: "warmer" }).success).toBe(
      false,
    );
  });

  it("ask its report for what they set", () => {
    expect(thermostat.desired({ heatTarget: 21 })).toEqual({ heatTarget: 21 });
    expect(thermostat.desired({ mode: "off" })).toEqual({ mode: "off" });
    expect(thermostat.desired({ mode: "cool", coolTarget: 24 })).toEqual({
      mode: "cool",
      coolTarget: 24,
    });
  });

  it("are carried out only where the thermostat can", () => {
    const can = (features: ThermostatFeatures, command: ThermostatCommand) =>
      thermostat.supports(features, command);
    expect(can(wall, { mode: "off" })).toBe(true);
    expect(can(valve, { mode: "off" })).toBe(false);
    expect(can(valve, { mode: "heat" })).toBe(true);
    expect(can(wall, { mode: "cool" })).toBe(false);
    expect(can(conditioner, { mode: "cool" })).toBe(true);
    // Within its side's range and on its steps.
    expect(can(wall, { heatTarget: 21.5 })).toBe(true);
    expect(can(wall, { heatTarget: 5 })).toBe(true);
    expect(can(wall, { heatTarget: 30 })).toBe(true);
    expect(can(wall, { heatTarget: 30.5 })).toBe(false);
    expect(can(wall, { heatTarget: 21.25 })).toBe(false);
    expect(can(valve, { heatTarget: 21.5 })).toBe(false);
    expect(can(valve, { heatTarget: 3 })).toBe(false);
    // Only a side it has.
    expect(can(wall, { coolTarget: 24 })).toBe(false);
    expect(can(conditioner, { heatTarget: 21 })).toBe(false);
    expect(can(heatPump, { heatTarget: 7, coolTarget: 32 })).toBe(true);
    expect(can(heatPump, { coolTarget: 15 })).toBe(false);
    // Both at once only where both are.
    expect(can(valve, { mode: "off", heatTarget: 21 })).toBe(false);
  });

  it("keep two targets at least the gap apart", () => {
    const can = (command: ThermostatCommand) =>
      thermostat.supports(heatPump, command);
    expect(can({ mode: "auto", heatTarget: 20, coolTarget: 22.5 })).toBe(true);
    expect(can({ mode: "auto", heatTarget: 20, coolTarget: 22 })).toBe(false);
    expect(can({ heatTarget: 23, coolTarget: 20 })).toBe(false);
    // One alone is the device's to hold apart, as far as the other's
    // range lets it.
    expect(can({ heatTarget: 23 })).toBe(true);
    expect(can({ heatTarget: 29.5 })).toBe(true);
    expect(can({ heatTarget: 30 })).toBe(false);
    expect(can({ mode: "heat", heatTarget: 30 })).toBe(false);
  });

  it("take on each side only what leaves the other the gap", () => {
    expect(targetsOf(heatPump, "heat")).toEqual({
      min: 7,
      max: 29.5,
      step: 0.5,
    });
    expect(targetsOf(heatPump, "cool")).toEqual(heatPump.cool);
    const close = thermostat.features.parse({
      ...heatPump,
      heat: { min: 15, max: 25, step: 1 },
      cool: { min: 16, max: 26, step: 1 },
      gap: 2.5,
    });
    // On each side's own steps: at most 23.5 is 23, at least 17.5 is 18.
    expect(targetsOf(close, "heat")).toEqual({ min: 15, max: 23, step: 1 });
    expect(targetsOf(close, "cool")).toEqual({ min: 18, max: 26, step: 1 });
    expect(targetsOf(wall, "heat")).toBe(wall.heat);
    expect(targetsOf(wall, "cool")).toBeUndefined();
  });

  it("take steps that don't divide evenly in binary", () => {
    const range = { min: 5, max: 30, step: 0.1 };
    expect(takesTarget(range, 21.3)).toBe(true);
    expect(takesTarget(range, 21.35)).toBe(false);
  });

  it("allow rounding at clipped limits converted from Fahrenheit", () => {
    const celsius = (fahrenheit: number) => ((fahrenheit - 32) * 5) / 9;
    const features: ThermostatFeatures = {
      modes: ["heat", "cool", "auto"],
      heat: { min: celsius(40), max: celsius(95), step: 5 / 9 },
      cool: { min: celsius(45), max: celsius(75), step: 5 / 9 },
      gap: 20 / 9,
    };
    expect(
      thermostat.supports(features, {
        mode: "auto",
        heatTarget: celsius(71),
        coolTarget: celsius(75),
      }),
    ).toBe(true);
    const heat = targetsOf(features, "heat")!;
    const cool = targetsOf(features, "cool")!;
    expect(takesTarget(heat, heat.max + heat.step)).toBe(false);
    expect(takesTarget(cool, cool.min - cool.step)).toBe(false);
    expect(takesTarget(cool, cool.min - cool.step * 1e-8)).toBe(true);
    expect(takesTarget(heat, heat.max - heat.step / 2)).toBe(false);
  });

  it("leave the gap below the highest cooling target on its steps", () => {
    const features: ThermostatFeatures = {
      modes: ["heat", "cool", "auto"],
      heat: { min: 10, max: 30, step: 0.5 },
      cool: { min: 16, max: 30.8, step: 1 },
      gap: 2,
    };
    expect(targetsOf(features, "heat")).toEqual({
      min: 10,
      max: 28,
      step: 0.5,
    });
    expect(thermostat.supports(features, { heatTarget: 28 })).toBe(true);
    expect(thermostat.supports(features, { heatTarget: 28.5 })).toBe(false);
  });

  it("are typed by the kind", () => {
    expectTypeOf(thermostat.desired({ heatTarget: 21 })).toEqualTypeOf<
      Partial<ThermostatState>
    >();
  });
});

describe("a thermostat's modes", () => {
  it("hold the room by the heating side in heat and auto, the cooling side in cool and auto", () => {
    expect(usesSide("heat", "heat")).toBe(true);
    expect(usesSide("auto", "heat")).toBe(true);
    expect(usesSide("cool", "heat")).toBe(false);
    expect(usesSide("cool", "cool")).toBe(true);
    expect(usesSide("auto", "cool")).toBe(true);
    expect(usesSide("off", "cool")).toBe(false);
  });
});

describe("where a thermostat is", () => {
  it("registers with its features, which have no default", () => {
    const features = {
      modes: ["off", "heat"],
      heat: { min: 5, max: 30, step: 0.5 },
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

  it("shows under Environment, keeps what it did, its targets and temperature, and has its own permissions", () => {
    expect(deviceCategoryOf("thermostat")?.id).toBe("environment");
    expect(historyFields.thermostat).toEqual([
      "heating",
      "cooling",
      "on",
      "heatTarget",
      "coolTarget",
      "temperature",
    ]);
    expect(permissionWords("en", readPermission("thermostat"))?.title).toBe(
      "See your thermostats",
    );
    expect(permissionWords("de", controlPermission("thermostat"))?.title).toBe(
      "Deine Thermostate steuern",
    );
  });
});

describe("what a thermostat that can't tell does", () => {
  const state = (
    mode: ThermostatState["mode"],
    temperature: number | null,
  ): ThermostatState => ({
    mode,
    temperature,
    heatTarget: 21,
    coolTarget: 24,
    action: null,
  });
  const at = (
    mode: ThermostatState["mode"],
    temperature: number | null,
    before: unknown = null,
  ) => withActionWorkedOut(state(mode, temperature), before).action;

  it("heats once its temperature is 0.3° below its heating target", () => {
    expect(at("heat", 20.8)).toBe("idle");
    expect(at("heat", 20.7)).toBe("heating");
    expect(at("heat", 18)).toBe("heating");
  });

  it("goes on heating until it reaches its heating target", () => {
    const heating = { ...state("heat", 20.7), action: "heating" };
    expect(at("heat", 20.9, heating)).toBe("heating");
    expect(at("heat", 21, heating)).toBe("idle");
    expect(at("heat", 20.9, { ...heating, action: "idle" })).toBe("idle");
  });

  it("cools once its temperature is 0.3° above its cooling target, until it reaches it", () => {
    expect(at("cool", 24.2)).toBe("idle");
    expect(at("cool", 24.3)).toBe("cooling");
    const cooling = { ...state("cool", 24.3), action: "cooling" };
    expect(at("cool", 24.1, cooling)).toBe("cooling");
    expect(at("cool", 24, cooling)).toBe("idle");
  });

  it("in auto heats below the range, cools above it and rests within it", () => {
    expect(at("auto", 19)).toBe("heating");
    expect(at("auto", 22)).toBe("idle");
    expect(at("auto", 26)).toBe("cooling");
  });

  it("only works the side its mode uses", () => {
    expect(at("heat", 30)).toBe("idle");
    expect(at("cool", 10)).toBe("idle");
  });

  it("is left as it was said by one that can tell or measures nothing", () => {
    const said: ThermostatState = { ...state("heat", 18), action: "idle" };
    expect(withActionWorkedOut(said, null)).toBe(said);
    expect(at("heat", null)).toBeNull();
  });

  it("goes on as it did through a reading it can't have, in the same mode", () => {
    const heating = { ...state("heat", 20), action: "heating" };
    const impossible = (mode: ThermostatState["mode"], before: unknown) =>
      withActionWorkedOut(state(mode, null), before, true).action;
    expect(impossible("heat", heating)).toBe("heating");
    expect(impossible("heat", { ...heating, action: "idle" })).toBe("idle");
    expect(impossible("cool", heating)).toBeNull();
    expect(impossible("heat", null)).toBeNull();
    expect(impossible("heat", { ...heating, action: null })).toBeNull();
  });

  it("does nothing once it is off, whatever it measures", () => {
    const heating = { ...state("heat", 20), action: "heating" };
    for (const temperature of [20, null]) {
      expect(at("off", temperature, heating)).toBe("idle");
    }
  });
});

describe("a thermostat's report", () => {
  const reported = (
    features: ThermostatFeatures,
    state: Partial<ThermostatState>,
  ) =>
    thermostatStateProblem(features, {
      mode: "heat",
      temperature: 20,
      heatTarget: 21,
      coolTarget: null,
      action: "idle",
      ...state,
    });

  it("is one its features allow", () => {
    expect(reported(wall, {})).toBeNull();
    expect(reported(heatPump, { mode: "auto", coolTarget: 24 })).toBeNull();
    expect(
      reported(conditioner, { mode: "cool", heatTarget: null, coolTarget: 24 }),
    ).toBeNull();
  });

  it("says what its features rule out", () => {
    expect(reported(valve, { mode: "off" })).toBe("it has no off mode");
    expect(reported(wall, { coolTarget: 24 })).toBe("it has no cool target");
    expect(
      reported(heatPump, { mode: "auto", heatTarget: 25, coolTarget: 18 }),
    ).toBe("its heat target is above its cool target");
  });
});
