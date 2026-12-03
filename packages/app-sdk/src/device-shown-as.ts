import { z } from "zod";

import { deviceTypes, shownAsOf, type DeviceType } from "./device-types.js";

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
