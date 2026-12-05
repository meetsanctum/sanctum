import { z } from "zod";

import type { CapabilityDefinition } from "./devices.js";
import { readingRanges } from "./readings.js";

// A thermostat: one heating control, such as a wall thermostat or a
// radiator valve. It holds a target and turns the heat on and off to reach
// it, by the temperature it measures where it sits. That temperature is
// its own, not the room's: a valve's sits by the radiator, so a device
// that measures the room brings a sensor for it as well.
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

/** What a thermostat can be set to do: nothing, or heat. */
export const thermostatModes = ["off", "heat"] as const;
export type ThermostatMode = (typeof thermostatModes)[number];

export const thermostatFeatures = z.strictObject({
  // The modes it has: a thermostat that cannot be turned off has only heat.
  modes: z
    .array(z.enum(thermostatModes))
    .min(1)
    .max(thermostatModes.length)
    .refine((list) => new Set(list).size === list.length, "each once")
    .refine((list) => list.includes("heat"), "a thermostat heats"),
  // The targets it takes: from min to max in steps of step, such as 5 to
  // 30 in steps of 0.5.
  target: z
    .strictObject({
      min: celsius,
      max: celsius,
      step: z.number().positive().max(10),
    })
    .refine((range) => range.min < range.max, "min must be below max"),
});

export const thermostatState = z.strictObject({
  mode: z.enum(thermostatModes),
  // What it heats to while it heats, and holds while it is off.
  target: celsius,
  // The temperature it goes by, where it measures one.
  current: celsius.nullable(),
  // Whether it calls for heat now, where it can tell.
  heating: z.boolean().nullable(),
});

// A mode, a target, or both at once.
export const thermostatCommand = z
  .strictObject({
    mode: z.enum(thermostatModes).optional(),
    target: celsius.optional(),
  })
  .refine(
    (command) => command.mode !== undefined || command.target !== undefined,
    "a command asks for something",
  );

export type ThermostatFeatures = z.output<typeof thermostatFeatures>;
export type ThermostatState = z.output<typeof thermostatState>;
export type ThermostatCommand = z.output<typeof thermostatCommand>;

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
 * Whether a thermostat with this range takes a target: within its range
 * and on one of its steps, so a device that rounds what it is sent never
 * leaves a command waiting for a target it will not report.
 */
export function takesTarget(
  range: ThermostatFeatures["target"],
  target: number,
): boolean {
  if (target < range.min || target > range.max) return false;
  const steps = (target - range.min) / range.step;
  return Math.abs(steps - Math.round(steps)) < stepTolerance;
}

/**
 * A thermostat: its features say which modes it has and which targets it
 * takes, its state what it is set to, the temperature it goes by and
 * whether it heats now, and its commands set its mode, its target or both,
 * which its report confirms.
 */
export const thermostat = {
  kind: "thermostat",
  version: 1,
  features: thermostatFeatures,
  state: thermostatState,
  command: thermostatCommand,
  desired(command) {
    const desired: Partial<ThermostatState> = {};
    if (command.mode !== undefined) desired.mode = command.mode;
    if (command.target !== undefined) desired.target = command.target;
    return desired;
  },
  supports(features, command) {
    if (command.mode !== undefined && !features.modes.includes(command.mode)) {
      return false;
    }
    return (
      command.target === undefined ||
      takesTarget(features.target, command.target)
    );
  },
  tier: "write",
} as const satisfies CapabilityDefinition<
  "thermostat",
  ThermostatFeatures,
  ThermostatState,
  ThermostatCommand
>;
