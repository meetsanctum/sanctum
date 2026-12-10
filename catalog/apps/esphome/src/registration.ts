import type { DeviceRegistration } from "@meetsanctum/app-sdk";

import type { Session } from "./connection.js";
import type { Mapping } from "./entities.js";
import { label, makerOf, typeOf } from "./models.js";
import { withoutMacSuffix } from "./sightings.js";

// What a device is in the core, from what its connection says: its name,
// maker and product, type, capabilities and firmware.

/** What a session says the device is, for the core's record. */
export function registrationOf(
  mac: string,
  session: Session,
  mapping: Mapping,
): DeviceRegistration {
  const { info } = session;
  const name =
    label(withoutMacSuffix(info.friendlyName ?? "", mac)) ??
    label(withoutMacSuffix(info.name ?? "", mac)) ??
    mac;
  const maker = makerOf(info);
  return {
    key: mac,
    name,
    ...maker,
    type: typeOf(mapping, name, maker.model),
    capabilities: mapping.mapped.map((each) => each.capability),
    firmware: {
      version: label(info.esphomeVersion),
      updatable: false,
      sleeps: info.hasDeepSleep === true,
    },
    // A light flashes to show itself, unless the device sleeps.
    identify:
      info.hasDeepSleep !== true &&
      mapping.mapped.some((each) => each.entity.type === "light"),
  };
}
