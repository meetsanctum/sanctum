import {
  deviceTypeOf,
  type DeviceRegistration,
  type SensorMeasure,
  type ThermostatRange,
} from "@meetsanctum/app-sdk";

import type { Component, Snapshot } from "./connection.js";
import { measuresRoom, modelName } from "./models.js";

// What a Shelly's components become in Sanctum: a heating thermostat a
// thermostat; a Wall Display's temperature, humidity and light level each
// a sensor; a relay a switch, unless a thermostat drives it, when it is
// the thermostat's to turn on and off. The rest, an energy meter's
// readings or a device's own temperature, has no part in Sanctum yet.

/**
 * The targets a Shelly thermostat takes: 5 to 35 °C in half degrees, as
 * its own screen sets them.
 */
export const targetRange: ThermostatRange = {
  min: 5,
  max: 35,
  step: 0.5,
};

type Capability = DeviceRegistration["capabilities"][number];

/** One of a device's parts, with the component behind it and its state. */
export type Part = {
  capability: Capability;
  /** The component, as "thermostat:0". */
  component: string;
  /** Its state as Sanctum's kind has it, or null while it says none. */
  state: Record<string, unknown> | null;
};

const number = (value: unknown, min = -50, max = 100) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max
    ? value
    : null;

// A reading goes to the core as the device says it, as a temperature
// below absolute zero where its sensor has failed: the core takes out one
// it can't have and shows a sensor error in its place.
const reading = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** A component's key split into its type and number: switch:1 is ["switch", 1]. */
function keyOf(key: string): [string, number] | null {
  const match = /^([a-z0-9]+):(\d{1,3})$/.exec(key);
  return match ? [match[1]!, Number(match[2])] : null;
}

/** A part's id: the kind alone for a component's first, as most have one. */
const idOf = (name: string, id: number) => (id === 0 ? name : `${name}-${id}`);

const measures: Record<string, [SensorMeasure, string]> = {
  temperature: ["temperature", "tC"],
  humidity: ["humidity", "rh"],
  illuminance: ["illuminance", "lux"],
};

/** The relays a thermostat drives, by number, as its system and its setup say. */
function drivenRelays(snapshot: Snapshot) {
  const relays = new Set<number>();
  const sys = snapshot.status.sys ?? {};
  if (Array.isArray(sys.relays_in_thermostat)) {
    for (const each of sys.relays_in_thermostat) {
      if (typeof each === "number") relays.add(each);
    }
  } else if (sys.relay_in_thermostat === true) {
    relays.add(0);
  }
  for (const [key, config] of Object.entries(snapshot.config)) {
    if (keyOf(key)?.[0] !== "thermostat") continue;
    const actuator = /^shelly:\/\/([^/]+)\/c\/switch:(\d+)$/i.exec(
      String(config.actuator ?? ""),
    );
    if (
      actuator?.[1]?.toLowerCase() === String(snapshot.info.id).toLowerCase()
    ) {
      relays.add(Number(actuator[2]));
    }
  }
  return relays;
}

function thermostatState(status: Component, config: Component) {
  const enabled = status.enable ?? config.enable;
  const target = number(status.target_C ?? config.target_C);
  if (typeof enabled !== "boolean" || target === null) return null;
  return {
    mode: enabled ? "heat" : "off",
    temperature: reading(status.current_C),
    heatTarget: target,
    coolTarget: null,
    // Off, it never heats; on, its relay's output says whether it does.
    action: !enabled
      ? "idle"
      : typeof status.output === "boolean"
        ? status.output
          ? "heating"
          : "idle"
        : null,
  };
}

/** Every part a device has, in the order Sanctum lists them. */
export function partsOf(snapshot: Snapshot): Part[] {
  const app = String(snapshot.info.app ?? "");
  const relays = drivenRelays(snapshot);
  const thermostats: Part[] = [];
  const sensors: Part[] = [];
  const switches: Part[] = [];
  const keys = new Set([
    ...Object.keys(snapshot.status),
    ...Object.keys(snapshot.config),
  ]);
  for (const key of [...keys].sort()) {
    const parsed = keyOf(key);
    if (!parsed) continue;
    const [name, id] = parsed;
    const status = snapshot.status[key] ?? {};
    const config = snapshot.config[key] ?? {};
    if (name === "thermostat") {
      // Only one set to heat: one set to cool is left out.
      if (config.type !== undefined && config.type !== "heating") continue;
      thermostats.push({
        capability: {
          id: idOf(name, id),
          kind: "thermostat",
          features: { modes: ["off", "heat"], heat: targetRange },
        },
        component: key,
        state: thermostatState(status, config),
      });
    } else if (name in measures && measuresRoom(app)) {
      const [measure, field] = measures[name]!;
      const value = reading(status[field]);
      sensors.push({
        capability: {
          id: idOf(name, id),
          kind: "sensor",
          features: { measures: measure },
        },
        component: key,
        state: value === null ? null : { value },
      });
    } else if (name === "switch" && !relays.has(id)) {
      switches.push({
        capability: { id: idOf(name, id), kind: "switch" },
        component: key,
        state:
          typeof status.output === "boolean" ? { on: status.output } : null,
      });
    }
  }
  return [...thermostats, ...sensors, ...switches];
}

const label = (text: unknown) =>
  typeof text === "string" && text.trim() ? text.trim().slice(0, 120) : null;

/** What a device is, for the core's record. */
export function registrationOf(
  key: string,
  snapshot: Snapshot,
  parts: Part[] = partsOf(snapshot),
): DeviceRegistration {
  const app = String(snapshot.info.app ?? "");
  const model = modelName(app);
  const kinds = parts.map((part) => part.capability.kind);
  const device = snapshot.config.sys?.device as Component | undefined;
  return {
    key,
    name:
      label(device?.name) ??
      label(snapshot.info.name) ??
      label(`Shelly ${model}`)!,
    manufacturer: "Shelly",
    model,
    type:
      app.includes("Plug") &&
      kinds.includes("switch") &&
      !kinds.includes("light")
        ? "plug"
        : deviceTypeOf(kinds),
    capabilities: parts.map((part) => part.capability),
    firmware: { version: label(snapshot.info.ver), updatable: false },
  };
}

/**
 * The call that carries out a command to one of its parts, and the call
 * that reads the part back once it has.
 */
export function callsOf(
  part: Part,
  command: Record<string, unknown>,
): {
  send: { method: string; params: Record<string, unknown> };
  read: { method: string; params: Record<string, unknown> };
} | null {
  const [, id] = keyOf(part.component)!;
  if (part.capability.kind === "thermostat") {
    const config: Record<string, unknown> = {};
    if (command.mode !== undefined) config.enable = command.mode === "heat";
    if (typeof command.heatTarget === "number") {
      config.target_C = command.heatTarget;
    }
    return {
      send: { method: "Thermostat.SetConfig", params: { id, config } },
      read: { method: "Thermostat.GetStatus", params: { id } },
    };
  }
  if (part.capability.kind === "switch" && typeof command.on === "boolean") {
    return {
      send: { method: "Switch.Set", params: { id, on: command.on } },
      read: { method: "Switch.GetStatus", params: { id } },
    };
  }
  return null;
}
