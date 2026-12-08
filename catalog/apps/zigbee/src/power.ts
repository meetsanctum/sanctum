import {
  power,
  type PowerFeatures,
  type PowerState,
} from "@meetsanctum/app-sdk";

import { access, type ZigbeeExpose } from "./types.js";
import { numericValue } from "./values.js";

// What a plug draws and has used, as Zigbee2MQTT publishes it: `power` in
// watts and `energy`, its meter, in kWh, each a numeric expose of the
// device's own. They become one `power` capability, a part of the device
// beside its switch. A plug that says only its power doesn't count its
// energy. Its voltage and current stay out, since nothing reads them, and
// so does an endpoint's own power (power_l1), which a device with several
// switches says beside the whole device's.

/** A reading's property and what to multiply it by for the kind's unit. */
type Reading = { property: string; scale: number };

export type PowerMapping = {
  kind: "power";
  id: "power";
  power: Reading;
  energy?: Reading;
  features: PowerFeatures;
  /** The properties Zigbee2MQTT can read again with /get. */
  readable: string[];
};

// Each unit Zigbee2MQTT says them in, onto watts and kWh.
const powerUnits: Record<string, number> = { W: 1, kW: 1000 };
const energyUnits: Record<string, number> = { kWh: 1, Wh: 0.001 };

const published = (expose: ZigbeeExpose) =>
  expose.access === undefined || (expose.access & access.state) !== 0;

const readable = (expose: ZigbeeExpose) =>
  expose.access !== undefined && (expose.access & access.get) !== 0;

function readingOf(
  expose: ZigbeeExpose | undefined,
  units: Record<string, number>,
): Reading | null {
  const scale = units[expose?.unit?.trim() ?? ""];
  return expose?.type === "numeric" &&
    expose.property &&
    !expose.endpoint &&
    scale !== undefined &&
    published(expose)
    ? { property: expose.property, scale }
    : null;
}

/**
 * A plug's power and energy from its `power` expose and the `energy`
 * beside it, in `exposes`; null for any other expose.
 */
export function mapPower(
  expose: ZigbeeExpose,
  exposes: readonly ZigbeeExpose[] = [expose],
): PowerMapping | null {
  if (expose.property !== "power") {
    return null;
  }
  const said = readingOf(expose, powerUnits);
  if (!said) {
    return null;
  }
  const energyExpose = exposes.find((each) => each.property === "energy");
  const energy = readingOf(energyExpose, energyUnits);
  return {
    kind: "power",
    id: "power",
    power: said,
    ...(energy ? { energy } : {}),
    features: { energy: energy !== null },
    readable: [
      ...(readable(expose) ? [said.property] : []),
      ...(energy && readable(energyExpose!) ? [energy.property] : []),
    ],
  };
}

// Readings that are only noise around nothing: some plugs say -0.3 W with
// nothing plugged in.
const noiseWatts = 5;

/**
 * What a device's message says it draws and has used, or null when it
 * says no power. A reading the kind can't take, such as more than any
 * plug draws, says nothing, and neither does an energy count below zero.
 */
export function powerStateOf(
  mapping: PowerMapping,
  payload: Record<string, unknown>,
): PowerState | null {
  const reading = numericValue(payload[mapping.power.property]);
  if (reading === null) {
    return null;
  }
  const watts = reading * mapping.power.scale;
  if (watts < -noiseWatts) {
    return null;
  }
  const state: PowerState = {
    power: Math.max(0, round(watts)),
  };
  if (mapping.energy) {
    const kWh = numericValue(payload[mapping.energy.property]);
    if (kWh !== null && kWh >= 0) {
      state.energy = round(kWh * mapping.energy.scale);
    }
  }
  return power.state.safeParse(state).success ? state : null;
}

// Scaling a reading leaves float noise (0.1 × 1000), which would be a
// change to the core each time.
const round = (value: number) => Math.round(value * 1e6) / 1e6;
