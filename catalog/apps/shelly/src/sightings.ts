import type { Sighting } from "@meetsanctum/app-sdk";

// Shelly's devices as the home's network announces them on mDNS: Gen2 and
// later firmware under _shelly._tcp, each by its Shelly id, such as
// ShellyWallDisplay-AABBCC000001, with its generation and firmware's name
// in its TXT record. A device is known by its id in lower case, which its
// connection checks: an address announced for it is only a claim.

export const shellyService = "_shelly._tcp";

/** One of Shelly's devices as its record announces it. */
export type Announced = {
  /** Its Shelly id in lower case, as the device's key. */
  key: string;
  /** Its firmware's name for it, such as WallDisplay or Plus1. */
  app: string;
  addresses: string[];
  port: number;
};

/** A device's key: its Shelly id in lower case. */
export const keyOf = (id: string) => id.trim().toLowerCase();

/** A sighting as one of Shelly's devices, or null for anything else. */
export function announcedOf(sighting: Sighting): Announced | null {
  if (sighting.service !== shellyService) return null;
  const generation = Number(sighting.txt.gen);
  const key = keyOf(sighting.name);
  if (!(generation >= 2) || !/^[a-z0-9][a-z0-9-]{0,127}$/.test(key)) {
    return null;
  }
  return {
    key,
    app: sighting.txt.app?.trim() ?? "",
    addresses: sighting.addresses,
    port: sighting.port,
  };
}
