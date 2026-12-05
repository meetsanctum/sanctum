import { z } from "zod";

import type { CapabilityDefinition } from "./devices.js";

// A motion sensor: whether it sees movement now, and the settings of its
// own it has, which its commands change.

/**
 * How readily a motion sensor sees motion, lowest first. A sensor declares
 * the levels it has, in this order, such as low, medium and high.
 */
export const motionSensitivities = [
  "low",
  "medium",
  "high",
  "very_high",
  "max",
] as const;
export type MotionSensitivity = (typeof motionSensitivities)[number];

const sensitivity = z.enum(motionSensitivities);
// How long after the last movement it says no motion, in seconds.
const clearAfter = z.number().int().min(0).max(65_535);

// A motion sensor's settings are the device's own, each only where the
// sensor has it: its sensitivity's levels, the range of how long it waits
// after the last movement before it says no motion, and whether its light
// blinks when it sees motion.
export const motionFeatures = z.strictObject({
  sensitivity: z
    .array(sensitivity)
    .min(2)
    .max(motionSensitivities.length)
    .refine(
      (levels) =>
        levels.every(
          (level, index) =>
            index === 0 ||
            motionSensitivities.indexOf(level) >
              motionSensitivities.indexOf(levels[index - 1]!),
        ),
      "each level once, lowest first",
    )
    .nullable()
    .default(null),
  clearAfter: z
    .strictObject({ min: clearAfter, max: clearAfter })
    .refine((range) => range.min <= range.max, "min must not exceed max")
    .nullable()
    .default(null),
  indicator: z.boolean().default(false),
});

// Whether it sees motion now, with its settings as it last reported them.
// Motion is movement: no motion says nothing moved for its wait, not that
// nobody is there.
const motionState = z.strictObject({
  motion: z.boolean(),
  sensitivity: sensitivity.optional(),
  clearAfter: clearAfter.optional(),
  indicator: z.boolean().optional(),
});

// A command changes its settings, never whether it sees motion.
const motionCommand = z
  .strictObject({
    sensitivity: sensitivity.optional(),
    clearAfter: clearAfter.optional(),
    indicator: z.boolean().optional(),
  })
  .refine(
    (command) =>
      command.sensitivity !== undefined ||
      command.clearAfter !== undefined ||
      command.indicator !== undefined,
    "a command asks for something",
  );

export type MotionFeatures = z.output<typeof motionFeatures>;
export type MotionState = z.output<typeof motionState>;
export type MotionCommand = z.output<typeof motionCommand>;

/**
 * Whether a motion sensor sees movement: its features say which settings it
 * has, its state whether it sees motion now, and its commands change those
 * settings, which its report confirms.
 */
export const motion = {
  kind: "motion",
  version: 1,
  features: motionFeatures,
  state: motionState,
  command: motionCommand,
  desired(command) {
    const desired: Partial<MotionState> = {};
    if (command.sensitivity !== undefined)
      desired.sensitivity = command.sensitivity;
    if (command.clearAfter !== undefined)
      desired.clearAfter = command.clearAfter;
    if (command.indicator !== undefined) desired.indicator = command.indicator;
    return desired;
  },
  supports(features, command) {
    if (
      command.sensitivity !== undefined &&
      !features.sensitivity?.includes(command.sensitivity)
    ) {
      return false;
    }
    if (command.clearAfter !== undefined) {
      const range = features.clearAfter;
      if (
        !range ||
        command.clearAfter < range.min ||
        command.clearAfter > range.max
      ) {
        return false;
      }
    }
    return command.indicator === undefined || features.indicator;
  },
  tier: "write",
} as const satisfies CapabilityDefinition<
  "motion",
  MotionFeatures,
  MotionState,
  MotionCommand
>;
