import { z } from "zod";

import type { CapabilityDefinition } from "./devices.js";

// What a device draws from the mains, as a plug that measures says it: its
// power now, in watts, and, where it counts it, the energy it has used, in
// kilowatt hours. It is the device's own meter, never a room's reading, so it
// is a kind of its own rather than a sensor's measure: a heater's 1,800 W
// does not belong beside a room's 21 °C. It takes no commands.

// No household circuit carries more than this, so a report above it is one
// the device got wrong.
const watts = z.number().min(0).max(100_000);

export const powerFeatures = z.strictObject({
  // Whether it counts the energy it has used.
  energy: z.boolean().default(false),
});

export const powerState = z.strictObject({
  power: watts,
  // Its running total, which only ever rises, except that a device that
  // restarts or is reset may count again from zero.
  energy: z.number().min(0).optional(),
});

const powerCommand = z.never();

export type PowerFeatures = z.output<typeof powerFeatures>;
export type PowerState = z.output<typeof powerState>;

/**
 * Under this a device draws no power to speak of: a plug's own meter reads a
 * watt or less with nothing running on it.
 */
export const idleWatts = 1;

/**
 * What a device draws: its features say whether it counts energy, its state
 * its power now in watts and, where it counts, its energy in kWh, and it
 * takes no commands.
 */
export const power = {
  kind: "power",
  version: 1,
  features: powerFeatures,
  state: powerState,
  command: powerCommand,
  // It takes no commands, so nothing is ever asked of it.
  desired: (command: never) => command,
  supports: () => false,
  tier: "read",
} as const satisfies CapabilityDefinition<
  "power",
  PowerFeatures,
  PowerState,
  never
>;
