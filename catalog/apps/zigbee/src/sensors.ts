import type {
  SensorFeatures,
  SensorMeasure,
  SensorState,
} from "@meetsanctum/app-sdk";

import { access, type ZigbeeExpose } from "./types.js";
import { numericValue } from "./values.js";

// A climate sensor's readings, a motion sensor's light level and a
// device's battery, as Zigbee2MQTT publishes them. Only the room's readings
// become `sensor` capabilities, by their exact property, so a plug's
// device_temperature or a thermostat's local_temperature never passes for a
// room's. The light level is in lux: Zigbee2MQTT 1.x says it as
// illuminance_lux beside a raw illuminance, 2.x as illuminance in lx; a raw
// reading, a dim-or-bright illumination and IKEA's
// illuminance_above_threshold are not one. The battery is the device's own,
// its charge and its battery_low alike, so both go into the report rather
// than a capability.

export type SensorMapping = {
  kind: "sensor";
  /** The capability's id in the core: what it measures. */
  id: SensorMeasure;
  property: string;
  features: SensorFeatures;
  /** Whether the device says it in Fahrenheit, which the core takes in Celsius. */
  fahrenheit: boolean;
  /** The properties Zigbee2MQTT can read again with /get. */
  readable: string[];
};

// What each reading is called in a device's state.
const measures: Record<string, SensorMeasure> = {
  temperature: "temperature",
  humidity: "humidity",
  illuminance: "illuminance",
  illuminance_lux: "illuminance",
};

// Whether an expose says the light level in lux: illuminance_lux whenever
// the device has it, its illuminance only in lx and without one.
function isLux(expose: ZigbeeExpose, exposes: readonly ZigbeeExpose[]) {
  if (expose.property === "illuminance_lux") {
    return true;
  }
  return (
    expose.unit?.trim() === "lx" &&
    !exposes.some((each) => each.property === "illuminance_lux")
  );
}

/**
 * A reading the device publishes, such as its temperature; null for any
 * other expose. `exposes` are all of the device's, which say whether its
 * illuminance is in lux.
 */
export function mapSensor(
  expose: ZigbeeExpose,
  exposes: readonly ZigbeeExpose[] = [expose],
): SensorMapping | null {
  const measure = measures[expose.property ?? ""];
  if (
    expose.type !== "numeric" ||
    !measure ||
    (measure === "illuminance" && !isLux(expose, exposes)) ||
    (expose.access !== undefined && (expose.access & access.state) === 0)
  ) {
    return null;
  }
  return {
    kind: "sensor",
    id: measure,
    property: expose.property!,
    features: { measures: measure },
    fahrenheit:
      measure === "temperature" && /^°?f$/i.test(expose.unit?.trim() ?? ""),
    readable:
      expose.access !== undefined && (expose.access & access.get) !== 0
        ? [expose.property!]
        : [],
  };
}

/**
 * A reading from a device's message, or null when it says none. A reading
 * a room can't have, such as the -100 some sensors say as they start, goes
 * to the core as it is, which shows it as a sensor error.
 */
export function sensorState(
  mapping: SensorMapping,
  payload: Record<string, unknown>,
): SensorState | null {
  const said = numericValue(payload[mapping.property]);
  if (said === null) {
    return null;
  }
  const value = mapping.fahrenheit
    ? Math.round(((said - 32) * 5 * 100) / 9) / 100
    : said;
  // A number too large to convert says nothing a report can carry.
  return Number.isFinite(value) ? { value } : null;
}

/** A device's battery charge in percent, as its message says it. */
export function batteryOf(payload: Record<string, unknown>) {
  const battery = numericValue(payload.battery);
  return battery !== null && battery >= 0 && battery <= 100
    ? Math.round(battery)
    : undefined;
}

/**
 * Whether a device says its battery is low, as its message's battery_low
 * says it: a sensor's own word, beside its charge or instead of one.
 */
export function batteryLowOf(payload: Record<string, unknown>) {
  return typeof payload.battery_low === "boolean"
    ? payload.battery_low
    : undefined;
}
