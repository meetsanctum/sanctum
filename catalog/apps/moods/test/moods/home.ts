import type {
  CapabilityInfo,
  DeviceInfo,
  LightFeatures,
  LightState,
  Places,
} from "@meetsanctum/app-sdk";
import { deviceTypeOf } from "@meetsanctum/app-sdk";

import type { Light, LightCapability } from "../../src/targets.js";

// A home for the moods' tests: an office and a kitchen, and lights, motion
// sensors and light sensors built as the core shows them.

export const places: Places = {
  home: {
    name: "Home",
    timeZone: "UTC",
    temperatureUnit: "celsius",
    currency: "CHF",
    hourCycle: "24h",
    language: "en",
  },
  floors: [],
  rooms: [
    { id: "office", name: "Office", floorId: null },
    { id: "kitchen", name: "Kitchen", floorId: null },
  ],
  zones: [],
};

const dimmable: LightFeatures = {
  brightness: true,
  colorTemperature: null,
  color: false,
};

export function lightCapability(
  state: LightState | null,
  options: {
    features?: Partial<LightFeatures>;
    sync?: CapabilityInfo["sync"];
    desired?: Partial<LightState>;
  } = {},
): LightCapability {
  return {
    id: "light",
    kind: "light",
    features: { ...dimmable, ...options.features },
    state,
    observed: state,
    desired: options.desired ?? null,
    sync: options.sync ?? "synced",
    setBy: null,
    changedAt: null,
    readingError: false,
  };
}

export function device(
  id: string,
  roomId: string | null,
  capabilities: CapabilityInfo[],
  availability: DeviceInfo["availability"] = "online",
): DeviceInfo {
  return {
    id,
    name: id,
    driverName: id,
    type: deviceTypeOf(capabilities.map((each) => each.kind)),
    driver: "sanctum.zigbee",
    manufacturer: null,
    model: null,
    roomId,
    availability,
    lastSeenAt: null,
    firmware: null,
    probe: false,
    identify: false,
    battery: null,
    batteryLow: null,
    shownAs: null,
    ownType: deviceTypeOf(capabilities.map((each) => each.kind)),
    leftAt: null,
    problem: null,
    capabilities,
  };
}

/** One light, as lightsInRoom gives it. */
export function light(
  id: string,
  state: LightState | null,
  options: Parameters<typeof lightCapability>[1] & { room?: string } = {},
): Light {
  const capability = lightCapability(state, options);
  return {
    device: device(id, options.room ?? "office", [capability]),
    capability,
  };
}

/** A motion sensor's motion, seeing it or not; null before its first report. */
export function motionCapability(motion: boolean | null): CapabilityInfo {
  const state = motion === null ? null : { motion };
  return {
    id: "occupancy",
    kind: "motion",
    features: {
      sensitivity: null,
      clearAfter: null,
      indicator: false,
    },
    state,
    observed: state,
    desired: null,
    sync: "synced",
    setBy: null,
    changedAt: null,
    readingError: false,
  };
}

/** A sensor reading the light level in lux; null before its first report. */
export function illuminanceCapability(lux: number | null): CapabilityInfo {
  const state = lux === null ? null : { value: lux };
  return {
    id: "illuminance",
    kind: "sensor",
    features: { measures: "illuminance" },
    state,
    observed: state,
    desired: null,
    sync: "synced",
    setBy: null,
    changedAt: null,
    readingError: false,
  };
}
