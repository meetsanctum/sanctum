import { z } from "zod";

import { deviceTypes, shownAsOf, type DeviceType } from "./device-types.js";

export const shownAsField = z
  .enum(deviceTypes.map((each) => each.id))
  .nullable()
  .default(null);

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
