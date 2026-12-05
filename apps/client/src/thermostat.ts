import type {
  CapabilityInfo,
  DeviceInfo,
  Language,
  TemperatureUnit,
  ThermostatFeatures,
  ThermostatState,
} from "@meetsanctum/app-sdk";
import { takesTarget } from "@meetsanctum/app-sdk";
import { formatTemperature, type Tile } from "@meetsanctum/ui-sdk";
import { compare } from "@meetsanctum/app-sdk/words";

import { thermostatWords } from "./thermostat-words";
import { tileWords } from "./tile-words";

// What thermostats say, in words: on a thermostat's tile, at the start of a
// room's line, on its dial, on Environment's card and in the home's status.
// A thermostat is heating, holding its target (idle), on without reporting
// its activity, or off. What it heats
// to is its target, and the temperature it goes by its own, which is not
// the room's: a room's line keeps its sensors' temperature. Temperatures
// are in degrees Celsius until they are shown, in the home's unit.

export type Thermostat = Extract<CapabilityInfo, { kind: "thermostat" }>;

export const isThermostat = (
  capability: CapabilityInfo,
): capability is Thermostat => capability.kind === "thermostat";

/** What a thermostat can report about its activity. */
export type Doing = "heating" | "idle" | "on" | "off";

export function doingOf(state: ThermostatState): Doing {
  if (state.mode === "off") return "off";
  if (state.heating === null) return "on";
  return state.heating ? "heating" : "idle";
}

/** The nearest target the device takes to a value, within its range. */
export function snapTarget(range: ThermostatFeatures["target"], value: number) {
  const { min, max, step } = range;
  const last = (max - min) / step;
  if (!Number.isSafeInteger(Math.ceil(last))) return min;
  // A declared endpoint can be a valid step even when adding the steps
  // in floating point lands just above it.
  const maxIsTarget = takesTarget(range, max);
  const limit = maxIsTarget ? Math.round(last) : Math.floor(last);
  const index = Math.max(0, Math.min(limit, Math.round((value - min) / step)));
  if (index === 0) return min;
  if (maxIsTarget && index === limit) return max;
  const target = min + index * step;
  return target <= max ? target : min + (index - 1) * step;
}

/** A temperature as a thermostat shows it, in the home's unit: "21°", "21.5°". */
export const degreesText = (
  language: Language,
  unit: TemperatureUnit,
  value: number,
) => formatTemperature(value, unit, { compact: true, language });

/** What it is doing with its target: "Heating to 21°", "Set to 21°" or "Off". */
export function doingText(
  language: Language,
  unit: TemperatureUnit,
  state: ThermostatState,
) {
  const words = thermostatWords[language];
  const target = degreesText(language, unit, state.target);
  switch (doingOf(state)) {
    case "heating":
      return words.heatingTo(target);
    case "idle":
    case "on":
      return words.setTo(target);
    case "off":
      return words.off;
  }
}

/** What a room's line opens with: "Heating to 21°", "Set to 21°", "Heating off". */
export function roomLineText(
  language: Language,
  unit: TemperatureUnit,
  state: ThermostatState,
) {
  return state.mode === "off"
    ? thermostatWords[language].heatingOff
    : doingText(language, unit, state);
}

/** A tile, with what a thermostat's is doing and says at the start of its room's line. */
export type ThermostatTile = Tile & {
  thermostat?: { doing: Doing; roomLine: string };
};

/**
 * A thermostat's tile: what it is doing, after the temperature it goes by
 * where it measures one ("17.5° · Heating to 21°") or a sensor error where
 * it reports one it can't have ("Sensor error · Off"), its flame's circle
 * in Ember while it heats. It switches nothing: a tap opens its detail.
 */
export function thermostatTile(
  language: Language,
  device: DeviceInfo,
  capability: Thermostat,
  base: Pick<Tile, "key" | "deviceId" | "capabilityId" | "roomId" | "name">,
  unit: TemperatureUnit,
  said: { offline: string; isQuiet: boolean },
): ThermostatTile {
  const words = tileWords[language];
  const tile = {
    ...base,
    kind: "thermostat" as const,
    look: "off" as const,
    on: false,
    dims: false,
    disabled: false,
  };
  if (device.availability === "offline") {
    return { ...tile, status: said.offline, disabled: true };
  }
  if (said.isQuiet) return { ...tile, status: words.quiet };
  const { state } = capability;
  if (!state) return { ...tile, status: words.waitingForReading };
  const doing = doingText(language, unit, state);
  const heating = doingOf(state) === "heating";
  return {
    ...tile,
    status:
      capability.sync === "conflict"
        ? words.notResponding
        : state.current !== null
          ? thermostatWords[language].withTemperature(
              degreesText(language, unit, state.current),
              doing,
            )
          : capability.readingError
            ? thermostatWords[language].withTemperature(
                words.sensorError,
                doing,
              )
            : doing,
    ...(heating && { heating }),
    thermostat: {
      doing: doingOf(state),
      roomLine: roomLineText(language, unit, state),
    },
  };
}

/**
 * The thermostat a room's line opens with: its first by name that answers,
 * since one that doesn't can't say what it is doing.
 */
export function roomThermostat<T extends ThermostatTile>(
  language: Language,
  tiles: readonly T[],
) {
  const byName = compare(language);
  return answering(tiles).sort((a, b) => byName(a.name, b.name))[0];
}

/** What a room's line opens with: its thermostat, what it says, and whether it heats. */
export type RoomLineThermostat = {
  tile: Tile;
  text: string;
  /** For a screen reader, with its name: "Office Thermostat, Heating to 21°". */
  label: string;
  heating: boolean;
};

/** The thermostat a room's line opens with, if any answers. */
export function roomLineThermostat(
  language: Language,
  tiles: readonly ThermostatTile[],
): RoomLineThermostat | null {
  const tile = roomThermostat(language, tiles);
  if (!tile) return null;
  const text = tile.thermostat.roomLine;
  return {
    tile,
    text,
    label: thermostatWords[language].roomLineLabel(tile.name, text),
    heating: tile.thermostat.doing === "heating",
  };
}

// The thermostats among some tiles that say what they are doing.
const answering = <T extends ThermostatTile>(tiles: readonly T[]) =>
  tiles.filter(
    (tile): tile is T & Required<Pick<ThermostatTile, "thermostat">> =>
      tile.kind === "thermostat" && !tile.disabled && !!tile.thermostat,
  );

/**
 * What some thermostats are doing, as Environment's card and the home's
 * status say it: "2 heating · 1 off", or "Not heating" when all report idle.
 * Those that don't answer aren't counted.
 */
export function thermostatsText(
  language: Language,
  tiles: readonly ThermostatTile[],
) {
  const words = thermostatWords[language];
  const own = answering(tiles);
  if (own.length === 0) return null;
  const count = (doing: Doing) =>
    own.filter((tile) => tile.thermostat.doing === doing).length;
  const heating = count("heating");
  const off = count("off");
  const parts = [
    ...(heating > 0 ? [words.heatingCount(heating)] : []),
    ...(off > 0 ? [words.offCount(off)] : []),
  ];
  if (parts.length > 0) return parts.join(" · ");
  return count("on") > 0 ? words.unknownHeating : words.notHeating;
}

/** How many of some thermostats heat now, for the home's status. */
export const heatingCount = (tiles: readonly ThermostatTile[]) =>
  answering(tiles).filter((tile) => tile.thermostat.doing === "heating").length;
