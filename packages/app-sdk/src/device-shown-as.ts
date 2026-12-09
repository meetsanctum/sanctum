import { z } from "zod";

import { deviceTypes, shownAsOf, type DeviceType } from "./device-types.js";
import type { DriverDevice } from "./firmware.js";

// What a driver may say a device starts shown as, in its registration and in
// what it found: one of the types its own type lists (showAs), or none.

export const shownAsField = z
  .enum(deviceTypes.map((each) => each.id))
  .nullable()
  .default(null);

/** Whether a driver's first Show as is one its type lists. */
export function isValidShownAs({
  type,
  shownAs,
}: {
  type: DeviceType | null;
  shownAs: DeviceType | null;
}): boolean {
  return (
    shownAs === null || (type !== null && shownAsOf(type).includes(shownAs))
  );
}

/**
 * A driver's own devices that stay on as the household shows them, a
 * fridge, a freezer, a router or another always-on device (staysOn in
 * device-types.ts), with the switches or lights each is switched by: all of
 * them, each time one joins or leaves them and as the driver starts
 * (driver.staysOn).
 */
export type DriverStaysOn = {
  devices: (DriverDevice & { capabilities: string[] })[];
};
