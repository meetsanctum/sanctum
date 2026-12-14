import type {
  CapabilityInfo,
  DeviceInfo,
  LightState,
  Places,
  SyncStatus,
  ThermostatFeatures,
  ThermostatState,
} from "@meetsanctum/app-sdk";
import { deviceTypeOf } from "@meetsanctum/app-sdk";

// Devices and capabilities for the tiles' tests.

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
    { id: "living", name: "Living room", floorId: null },
    { id: "kitchen", name: "Kitchen", floorId: null },
  ],
  zones: [],
};

export function light(
  state: LightState | null,
  sync: SyncStatus = "synced",
): CapabilityInfo {
  return {
    id: "light",
    kind: "light",
    features: { brightness: true, colorTemperature: null, color: false },
    state,
    observed: state,
    desired: null,
    sync,
    setBy: null,
    changedAt: null,
    readingError: false,
  };
}

export function plug(id: string, on: boolean): CapabilityInfo {
  const state = { on };
  return {
    id,
    kind: "switch",
    features: {},
    state,
    observed: state,
    desired: null,
    sync: "synced",
    setBy: null,
    changedAt: null,
    readingError: false,
  };
}

export function device(
  id: string,
  name: string,
  roomId: string | null,
  capabilities: CapabilityInfo[],
  availability: DeviceInfo["availability"] = "online",
): DeviceInfo {
  return {
    id,
    name,
    driverName: name,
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

// A remote with a button and nothing to switch.
export function remote(id: string, name: string, roomId: string | null) {
  return device(id, name, roomId, [
    {
      id: "button",
      kind: "button",
      features: { actions: ["single", "double", "hold"], holds: [] },
      state: null,
      observed: null,
      desired: null,
      sync: "synced",
      setBy: null,
      changedAt: null,
      readingError: false,
    },
  ]);
}

export function reading(
  measure: "temperature" | "humidity" | "illuminance",
  value: number | null,
): CapabilityInfo {
  const state = value === null ? null : { value };
  return {
    id: measure,
    kind: "sensor",
    features: { measures: measure },
    state,
    observed: state,
    desired: null,
    sync: "synced",
    setBy: null,
    changedAt: null,
    readingError: false,
  };
}

export const climate = (
  id: string,
  roomId: string | null,
  temperature: number | null,
  humidity: number | null,
  availability: DeviceInfo["availability"] = "online",
) =>
  device(
    id,
    `${id} sensor`,
    roomId,
    [reading("temperature", temperature), reading("humidity", humidity)],
    availability,
  );

export function motionCapability(
  motion: boolean | null,
  changedAt: string | null = null,
): CapabilityInfo {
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
    changedAt,
    readingError: false,
  };
}

// A thermostat that takes 5 to 30 degrees in halves, and can be turned off.
export function thermostatCapability(
  state: ThermostatState | null,
  modes: ThermostatFeatures["modes"] = ["off", "heat"],
): CapabilityInfo {
  return {
    id: "thermostat",
    kind: "thermostat",
    features: {
      modes,
      ...(modes.some((mode) => mode === "heat" || mode === "auto") && {
        heat: { min: 5, max: 30, step: 0.5 },
      }),
      ...(modes.some((mode) => mode === "cool" || mode === "auto") && {
        cool: { min: 16, max: 32, step: 0.5 },
      }),
      ...(modes.includes("auto") && { gap: 2 }),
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

export const thermostat = (
  id: string,
  name: string,
  roomId: string | null,
  state: ThermostatState | null,
  availability: DeviceInfo["availability"] = "online",
) => device(id, name, roomId, [thermostatCapability(state)], availability);
