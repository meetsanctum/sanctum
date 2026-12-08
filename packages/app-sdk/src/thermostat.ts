import { z } from "zod";

import type { CapabilityDefinition } from "./devices.js";
import { readingRanges } from "./readings.js";

// A thermostat: one heating or cooling control, such as a wall thermostat,
// a radiator valve or a heat pump. It holds a heating target, a cooling
// target or both, and heats or cools to reach them by the temperature it
// measures where it sits. That temperature is its own, not the room's: a
// valve's sits by the radiator, so a device that measures the room brings a
// sensor for it as well.
//
// Its modes are those every standard shares (Matter's Thermostat cluster,
// HomeKit, Home Assistant's climate): off; heat, holding the room at its
// heating target; cool, holding it at its cooling target; and auto,
// keeping it between the two, heating below the first and cooling above the
// second. Auto is that range, never a device following its own schedule:
// such a device reports the mode it is in. Each target is kept while its
// mode is not in use, so switching from cool back to heat returns to the
// last heating target.
//
// Temperatures are in degrees Celsius whatever the device says, as a
// sensor's are, so a rule such as "below 19 °C" keeps its meaning; a
// driver converts a device that speaks Fahrenheit. A target is always a
// temperature, never a step up or down: whoever wants it warmer works the
// new target out from the state, so a command sent twice lands in the same
// place.

// The temperatures a reading can be, for its targets too (readings.ts). A
// temperature it goes by beyond them is one its sensor got wrong, which the
// core takes out of a report as an error.
const celsius = z
  .number()
  .min(readingRanges.temperature.min)
  .max(readingRanges.temperature.max);

/** What a thermostat can be set to do. */
export const thermostatModes = ["off", "heat", "cool", "auto"] as const;
export type ThermostatMode = (typeof thermostatModes)[number];

/** What a thermostat is doing now. */
export const thermostatActions = ["idle", "heating", "cooling"] as const;
export type ThermostatAction = (typeof thermostatActions)[number];

/** The two sides a thermostat can have, each with its own target. */
export type ThermostatSide = "heat" | "cool";

// The targets one side takes: from min to max in steps of step, such as 5
// to 30 in steps of 0.5.
const targetRange = z
  .strictObject({
    min: celsius,
    max: celsius,
    step: z.number().positive().max(10),
  })
  .refine((range) => range.min < range.max, "min must be below max");

export const thermostatFeatures = z
  .strictObject({
    // The modes it has: a thermostat that cannot be turned off has no off.
    modes: z
      .array(z.enum(thermostatModes))
      .min(1)
      .max(thermostatModes.length)
      .refine((list) => new Set(list).size === list.length, "each once")
      .refine(
        (list) => list.some((mode) => mode !== "off"),
        "a thermostat heats or cools",
      ),
    // Each side's targets, where a mode uses it: heat and auto the heating
    // side, cool and auto the cooling side.
    heat: targetRange.optional(),
    cool: targetRange.optional(),
    // How far apart, at least, its cooling target stays above its heating
    // target, where it has both, such as Matter's MinSetpointDeadBand.
    gap: z.number().min(0).max(10).optional(),
  })
  .superRefine((features, context) => {
    for (const side of ["heat", "cool"] as const) {
      const used = features.modes.some((mode) => usesSide(mode, side));
      if (used && !features[side]) {
        context.addIssue({
          code: "custom",
          path: [side],
          message: `a thermostat that can ${side} says its ${side} targets`,
        });
      }
      if (!used && features[side]) {
        context.addIssue({
          code: "custom",
          path: [side],
          message: `only a thermostat that can ${side} says ${side} targets`,
        });
      }
    }
    if (features.modes.includes("auto") && features.gap === undefined) {
      context.addIssue({
        code: "custom",
        path: ["gap"],
        message: "a thermostat with auto says its gap",
      });
    }
  });

export const thermostatState = z
  .strictObject({
    mode: z.enum(thermostatModes),
    // The temperature it goes by, where it measures one.
    temperature: celsius.nullable(),
    // What it heats to in heat and holds as the bottom of the range in auto;
    // null where it doesn't heat.
    heatTarget: celsius.nullable(),
    // What it cools to in cool and holds as the top of the range in auto;
    // null where it doesn't cool.
    coolTarget: celsius.nullable(),
    // Whether it heats, cools or does neither now, where it can tell.
    action: z.enum(thermostatActions).nullable(),
  })
  .superRefine((state, context) => {
    for (const side of ["heat", "cool"] as const) {
      const field = targetOf[side];
      if (usesSide(state.mode, side) && state[field] === null) {
        context.addIssue({
          code: "custom",
          path: [field],
          message: `a thermostat in ${state.mode} mode says its ${side} target`,
        });
      }
    }
  });

// A mode, a target, or several at once.
export const thermostatCommand = z
  .strictObject({
    mode: z.enum(thermostatModes).optional(),
    heatTarget: celsius.optional(),
    coolTarget: celsius.optional(),
  })
  .refine(
    (command) =>
      command.mode !== undefined ||
      command.heatTarget !== undefined ||
      command.coolTarget !== undefined,
    "a command asks for something",
  );

export type ThermostatFeatures = z.output<typeof thermostatFeatures>;
export type ThermostatState = z.output<typeof thermostatState>;
export type ThermostatCommand = z.output<typeof thermostatCommand>;
export type ThermostatRange = z.output<typeof targetRange>;

/** Whether a mode holds the room by this side's target. */
export function usesSide(mode: ThermostatMode, side: ThermostatSide): boolean {
  return mode === side || mode === "auto";
}

/** The target field of a side. */
export const targetOf = {
  heat: "heatTarget",
  cool: "coolTarget",
} as const satisfies Record<ThermostatSide, keyof ThermostatState>;

const stepTolerance = 1e-6;

/** Whether two targets differ only by floating-point error at this step size. */
export function sameThermostatTarget(
  step: number,
  reported: number,
  requested: number,
): boolean {
  return Math.abs(reported - requested) / step < stepTolerance;
}

/**
 * Whether a side with this range takes a target: within its range and on
 * one of its steps, so a device that rounds what it is sent never leaves a
 * command waiting for a target it will not report.
 */
export function takesTarget(range: ThermostatRange, target: number): boolean {
  if (
    (target < range.min &&
      !sameThermostatTarget(range.step, target, range.min)) ||
    (target > range.max && !sameThermostatTarget(range.step, target, range.max))
  ) {
    return false;
  }
  const steps = (target - range.min) / range.step;
  return Math.abs(steps - Math.round(steps)) < stepTolerance;
}

/**
 * What a thermostat's features rule out of a state it reports, in a few
 * words, or null: a mode it doesn't have, a target on a side it doesn't
 * have, or in auto a heating target above the cooling one.
 */
export function thermostatStateProblem(
  features: ThermostatFeatures,
  state: ThermostatState,
): string | null {
  if (!features.modes.includes(state.mode)) {
    return `it has no ${state.mode} mode`;
  }
  for (const side of ["heat", "cool"] as const) {
    if (!features[side] && state[targetOf[side]] !== null) {
      return `it has no ${side} target`;
    }
  }
  if (
    state.mode === "auto" &&
    state.heatTarget !== null &&
    state.coolTarget !== null &&
    state.heatTarget > state.coolTarget
  ) {
    return "its heat target is above its cool target";
  }
  return null;
}

/**
 * The targets a side takes: its range, less those that would bring the
 * other side's further limit closer than the gap, where it has both, as
 * Matter keeps a heating target at least the dead band below the highest
 * cooling target in every mode. Each stays on the side's own steps.
 */
export function targetsOf(
  features: ThermostatFeatures,
  side: ThermostatSide,
): ThermostatRange | undefined {
  const range = features[side];
  const { heat, cool, gap } = features;
  if (!range || !heat || !cool || gap === undefined) return range;
  const steps = (value: number) => (value - range.min) / range.step;
  if (side === "heat") {
    const highest = takesTarget(cool, cool.max)
      ? cool.max
      : cool.min + Math.floor((cool.max - cool.min) / cool.step) * cool.step;
    const limit = highest - gap;
    if (limit >= range.max) return range;
    const below = Math.floor(steps(limit) + stepTolerance);
    return { ...range, max: range.min + below * range.step };
  }
  const limit = heat.min + gap;
  if (limit <= range.min) return range;
  const above = Math.ceil(steps(limit) - stepTolerance);
  return { ...range, min: range.min + above * range.step };
}

/**
 * How far past a target, in degrees, a thermostat that can't tell what it
 * does is taken to start heating or cooling: real ones wait as far before
 * they call for heat or cold, so the guess doesn't flip with each reading
 * near the target.
 */
export const actionBand = 0.3;

// Rounded, so 21 less 0.3 is 20.7 and not a hair beside it.
const rounded = (value: number) => Math.round(value * 1000) / 1000;

/**
 * A thermostat's state with what it does worked out where it can't tell:
 * one that is off does nothing, so turning it off stops it; one that
 * measures a temperature heats once that is `actionBand` below its heating
 * target, in heat or auto, and goes on until it reaches it, and cools once
 * it is `actionBand` above its cooling target, in cool or auto, and goes on
 * until it reaches it. `before` is the state it had, which says on which
 * side of a band it was. One that can tell, or is on but measures nothing,
 * keeps what it said. One whose temperature was taken out as one it can't
 * have (`readingError`) goes on doing what it did in the same mode, since
 * the reading says nothing new.
 */
export function withActionWorkedOut(
  state: ThermostatState,
  before: unknown,
  readingError = false,
): ThermostatState {
  if (state.action !== null) return state;
  if (state.mode === "off") return { ...state, action: "idle" };
  const { temperature, heatTarget, coolTarget } = state;
  const earlier =
    typeof before === "object" && before !== null
      ? (before as { action?: unknown; mode?: unknown })
      : {};
  const was = earlier.action;
  if (temperature === null) {
    return readingError &&
      earlier.mode === state.mode &&
      (thermostatActions as readonly unknown[]).includes(was)
      ? { ...state, action: was as ThermostatAction }
      : state;
  }
  const heats =
    usesSide(state.mode, "heat") &&
    heatTarget !== null &&
    (was === "heating"
      ? temperature < heatTarget
      : temperature <= rounded(heatTarget - actionBand));
  const cools =
    usesSide(state.mode, "cool") &&
    coolTarget !== null &&
    (was === "cooling"
      ? temperature > coolTarget
      : temperature >= rounded(coolTarget + actionBand));
  return {
    ...state,
    action: heats ? "heating" : cools ? "cooling" : "idle",
  };
}

/**
 * A thermostat: its features say which modes it has, which targets each
 * side takes and how far apart they stay, its state what it is set to, the
 * temperature it goes by and what it does now, and its commands set its
 * mode, its targets or both, which its report confirms.
 */
export const thermostat = {
  kind: "thermostat",
  version: 2,
  features: thermostatFeatures,
  state: thermostatState,
  command: thermostatCommand,
  desired(command) {
    const desired: Partial<ThermostatState> = {};
    if (command.mode !== undefined) desired.mode = command.mode;
    if (command.heatTarget !== undefined) {
      desired.heatTarget = command.heatTarget;
    }
    if (command.coolTarget !== undefined) {
      desired.coolTarget = command.coolTarget;
    }
    return desired;
  },
  supports(features, command) {
    if (command.mode !== undefined && !features.modes.includes(command.mode)) {
      return false;
    }
    for (const side of ["heat", "cool"] as const) {
      const target = command[targetOf[side]];
      if (target === undefined) continue;
      const range = targetsOf(features, side);
      if (!range || !takesTarget(range, target)) return false;
    }
    // Both at once stay at least the gap apart, within a thousandth of a
    // step as dials hold it, so a gap converted from Fahrenheit still
    // counts. One alone is held to it by the device, which reports the
    // other where it moves it, as far as the other's range lets it
    // (targetsOf).
    const { heatTarget, coolTarget } = command;
    const step = Math.min(features.heat?.step ?? 1, features.cool?.step ?? 1);
    return (
      heatTarget === undefined ||
      coolTarget === undefined ||
      coolTarget - heatTarget >= (features.gap ?? 0) - step / 1_000
    );
  },
  tier: "write",
} as const satisfies CapabilityDefinition<
  "thermostat",
  ThermostatFeatures,
  ThermostatState,
  ThermostatCommand
>;
