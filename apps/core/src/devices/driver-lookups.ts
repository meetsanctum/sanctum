import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { and, eq } from "drizzle-orm";

import type { CoreDatabase } from "../database.js";
import type { DeviceReads } from "./reads.js";
import { devices } from "./schema.js";

/** Devices by the core's id and by the driver's own keys. */
export function createDriverLookups(
  db: CoreDatabase,
  reads: DeviceReads,
  loadEvery: () => DeviceInfo[],
) {
  return {
    /** A driver's devices, hidden or not, as when it's removed or added back. */
    ofDriver(driver: string): DeviceInfo[] {
      return loadEvery().filter((device) => device.driver === driver);
    },

    // A device as the core keeps it, with its driver and key.
    row(id: string) {
      return reads.device(id) ?? null;
    },

    // A driver's own id for each of its devices, by the core's.
    keysOf(driver: string): ReadonlyMap<string, string> {
      return new Map(
        db
          .select({ id: devices.id, key: devices.key })
          .from(devices)
          .where(eq(devices.driver, driver))
          .all()
          .map(({ id, key }) => [id, key]),
      );
    },

    // The core's id for a driver's device, if it has it.
    idFor(driver: string, key: string): string | null {
      return (
        db
          .select({ id: devices.id })
          .from(devices)
          .where(and(eq(devices.driver, driver), eq(devices.key, key)))
          .get()?.id ?? null
      );
    },
  };
}
