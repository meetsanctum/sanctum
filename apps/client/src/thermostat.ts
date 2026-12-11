import type {
  CapabilityInfo,
  DeviceInfo,
  Language,
  TemperatureUnit,
  ThermostatFeatures,
  ThermostatMode,
  ThermostatRange,
  ThermostatSide,
  ThermostatState,
} from "@meetsanctum/app-sdk";
import { takesTarget, targetOf, targetsOf } from "@meetsanctum/app-sdk";
import {
  formatTemperature,
  formatTemperatureRange,
  type Tile,
} from "@meetsanctum/ui-sdk";
import { compare } from "@meetsanctum/app-sdk/words";

import { thermostatWords } from "./thermostat-words";
import { tileWords } from "./tile-words";

// What thermostats say, in words: on a thermostat's tile, in a room's
// line, on its dial, on Environment's card and in the home's status.
// A thermostat is heating, cooling, holding its target (idle), on without
// reporting its activity, or off. What it heats to is its heating target,
// what it cools to its cooling target, and in auto it keeps the room
// between the two ("Keeping 20 – 24°"). The temperature it goes by is its
// own, which is not the room's: a room's line keeps its sensors'
// temperature, and takes a thermostat's only where no sensor reads one.
// Temperatures are in degrees Celsius until they are shown, in the home's
// unit.

export type Thermostat = Extract<CapabilityInfo, { kind: "thermostat" }>;

export const isThermostat = (
  capability: CapabilityInfo,
): capability is Thermostat => capability.kind === "thermostat";

/** What a thermostat can report about its activity. */
export type Doing = "heating" | "cooling" | "idle" | "on" | "off";

export function doingOf(state: ThermostatState): Doing {
  if (state.mode === "off") return "off";
  if (state.action === null) return "on";
  return state.action;
}

/**
 * The side whose target a thermostat works towards now: cooling's in cool,
 * and in auto while it cools; heating's otherwise.
 */
export function sideNow(state: ThermostatState): ThermostatSide {
  return state.mode === "cool" ||
    (state.mode === "auto" && state.action === "cooling")
    ? "cool"
    : "heat";
}

/**
 * The side a thermostat's dial sets: the one it works towards now, or the
 * one it has where that is the other, as a cooler that is off.
 */
export function dialSideOf(
  features: ThermostatFeatures,
  state: ThermostatState | null,
): ThermostatSide {
  const side = state ? sideNow(state) : "heat";
  return features[side] ? side : side === "heat" ? "cool" : "heat";
}

/** The target it works towards now (sideNow), or the one it has. */
export function targetNow(state: ThermostatState): number {
  return (
    state[targetOf[sideNow(state)]] ?? state.heatTarget ?? state.coolTarget ?? 0
  );
}

/**
 * The targets a side takes (targetsOf), or the other side's where it lacks
 * it.
 */
export function rangeOf(
  features: ThermostatFeatures,
  side: ThermostatSide,
): ThermostatRange {
  return (targetsOf(features, side) ??
    targetsOf(features, "heat") ??
    targetsOf(features, "cool"))!;
}

/**
 * The targets a dial's ring spans: from the lowest either side takes to the
 * highest, so the ring stays the same in every mode.
 */
export function ringOf(features: ThermostatFeatures): ThermostatRange {
  const sides = [features.heat, features.cool].filter(
    (range): range is ThermostatRange => range !== undefined,
  );
  return {
    min: Math.min(...sides.map((range) => range.min)),
    max: Math.max(...sides.map((range) => range.max)),
    step: sides[0]!.step,
  };
}

/** Whether it has modes beyond off and heat, which a mode control chooses between. */
export const hasModeControl = (features: ThermostatFeatures) =>
  features.modes.some((mode) => mode !== "off" && mode !== "heat");

/** The modes a mode control lists, in a fixed order. */
export const modeOrder = ["off", "heat", "cool", "auto"] as const;

/** The mode turning it on sets: heat where it heats, else the first it has. */
export function onModeOf(features: ThermostatFeatures): ThermostatMode {
  return features.modes.includes("heat")
    ? "heat"
    : (features.modes.find((mode) => mode !== "off") ?? "heat");
}

/** The nearest target the device takes to a value, within its range. */
export function snapTarget(range: ThermostatRange, value: number) {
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

/** Two targets as a range: "20 – 24°". */
export const rangeText = (
  language: Language,
  unit: TemperatureUnit,
  low: number,
  high: number,
) => formatTemperatureRange(low, high, unit, { compact: true, language });

/**
 * Whether it keeps a range now: in auto while it neither heats nor cools,
 * with both targets.
 */
export const keepsRange = (state: ThermostatState) =>
  state.mode === "auto" &&
  state.action !== "heating" &&
  state.action !== "cooling" &&
  state.heatTarget !== null &&
  state.coolTarget !== null;

/**
 * What it works towards, in words: its target now ("21°"), or the range it
 * keeps ("20 – 24°").
 */
export function targetText(
  language: Language,
  unit: TemperatureUnit,
  state: ThermostatState,
) {
  return keepsRange(state)
    ? rangeText(language, unit, state.heatTarget!, state.coolTarget!)
    : degreesText(language, unit, targetNow(state));
}

/**
 * What it is doing with its target: "Heating to 21°", "Cooling to 24°",
 * "Set to 21°", "Keeping 20 – 24°" or "Off".
 */
export const doingText = (
  language: Language,
  unit: TemperatureUnit,
  state: ThermostatState,
) =>
  doingWords(
    language,
    doingOf(state),
    targetText(language, unit, state),
    keepsRange(state),
  );

/**
 * What it is doing with a target already in words ("21°"), or with the
 * range it keeps ("20 – 24°").
 */
export function doingWords(
  language: Language,
  doing: Doing,
  target: string,
  keeping = false,
) {
  const words = thermostatWords[language];
  switch (doing) {
    case "heating":
      return words.heatingTo(target);
    case "cooling":
      return words.coolingTo(target);
    case "idle":
    case "on":
      return keeping ? words.keeping(target) : words.setTo(target);
    case "off":
      return words.off;
  }
}

/**
 * A tile, with what a thermostat's is doing and its target, and the
 * temperature it goes by where it reads one it can have, for a room's line.
 */
export type ThermostatTile = Tile & {
  thermostat?: {
    doing: Doing;
    /** What it works towards: "21°", or the range it keeps ("20 – 24°"). */
    target: string;
    /** Whether the target is the range it keeps. */
    keeping?: boolean;
    current?: string;
    /** Whether it can cool, which Environment's card counts in. */
    cools?: boolean;
  };
};

/**
 * A thermostat's tile: the temperature it goes by, in Ember while it heats
 * and Sky while it cools, and its name, with what it is doing for screen
 * readers ("17.5° · Heating to 21°"). Without a temperature it shows its
 * flame, or its snowflake while it cools, and says what it is doing, or
 * that it has a sensor error ("Sensor error · Off"). It switches nothing: a
 * tap opens its detail.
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
    ...(device.inRoomSummaries === false && {
      inRoomSummaries: false as const,
    }),
  };
  if (device.availability === "offline") {
    return { ...tile, status: said.offline, disabled: true };
  }
  if (said.isQuiet) return { ...tile, status: words.quiet };
  const { state } = capability;
  if (!state) return { ...tile, status: words.waitingForReading };
  const doing = doingText(language, unit, state);
  const { action } = state;
  return {
    ...tile,
    status:
      capability.sync === "conflict"
        ? words.notResponding
        : state.temperature !== null
          ? thermostatWords[language].withTemperature(
              degreesText(language, unit, state.temperature),
              doing,
            )
          : capability.readingError
            ? thermostatWords[language].withTemperature(
                words.sensorError,
                doing,
              )
            : doing,
    ...((action === "heating" || action === "cooling") && { action }),
    // It shows the temperature it goes by in place of its flame, and its
    // name alone, unless it missed the last command, which it says.
    ...(state.temperature !== null && {
      temperature: degreesText(language, unit, state.temperature),
      ...(capability.sync !== "conflict" && { statusSpokenOnly: true }),
    }),
    thermostat: {
      doing: doingOf(state),
      target: targetText(language, unit, state),
      ...(keepsRange(state) && { keeping: true }),
      ...(capability.features.cool && { cools: true }),
      ...(state.temperature !== null &&
        capability.sync !== "conflict" && {
          current: degreesText(language, unit, state.temperature),
        }),
    },
  };
}

/**
 * The thermostat a room's temperature opens: its first by name that heats
 * or cools, else its first by name. One that doesn't answer is left out.
 */
export function roomThermostat<T extends ThermostatTile>(
  language: Language,
  tiles: readonly T[],
) {
  const byName = compare(language);
  const own = answering(tiles).sort((a, b) => byName(a.name, b.name));
  return (
    own.find(
      (tile) =>
        tile.thermostat.doing === "heating" ||
        tile.thermostat.doing === "cooling",
    ) ?? own[0]
  );
}

/** The thermostat behind a room's temperature in its line, which opens it. */
export type RoomLineThermostat = {
  tile: Tile;
  /**
   * Whether it heats or cools, which turns the temperature Ember with a
   * flame or Sky with a snowflake.
   */
  action: "heating" | "cooling" | null;
  /** What it is doing, for a screen reader and where no temperature is read: "Heating to 21°". */
  doing: string;
  /** The temperature it goes by, for a room whose sensors read none: "17.5°". */
  current?: string;
};

export function roomLineThermostat(
  language: Language,
  tiles: readonly ThermostatTile[],
): RoomLineThermostat | null {
  const tile = roomThermostat(language, tiles);
  if (!tile) return null;
  const { doing, target, keeping, current } = tile.thermostat;
  return {
    tile,
    action: doing === "heating" || doing === "cooling" ? doing : null,
    doing: doingWords(language, doing, target, keeping),
    ...(tile.inRoomSummaries !== false && current !== undefined && { current }),
  };
}

// The thermostats among some tiles that say what they are doing.
const answering = <T extends ThermostatTile>(tiles: readonly T[]) =>
  tiles.filter(
    (tile): tile is T & Required<Pick<ThermostatTile, "thermostat">> =>
      tile.kind === "thermostat" && !tile.disabled && !!tile.thermostat,
  );

/** Whether any of some thermostats that answer can cool. */
export const someCool = (tiles: readonly ThermostatTile[]) =>
  answering(tiles).some((tile) => tile.thermostat.cools === true);

/**
 * What some thermostats are doing, as Environment's card says it:
 * "2 heating · 1 cooling · 1 off", or when all are on and neither heat nor
 * cool, "Not heating" where none can cool, else "Idle". Those that don't
 * answer aren't counted.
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
  const cooling = count("cooling");
  const off = count("off");
  const parts = [
    ...(heating > 0 ? [words.heatingCount(heating)] : []),
    ...(cooling > 0 ? [words.coolingCount(cooling)] : []),
    ...(off > 0 ? [words.offCount(off)] : []),
  ];
  if (parts.length > 0) return parts.join(" · ");
  const cools = someCool(own);
  if (count("on") > 0) return cools ? words.unknownDoing : words.unknownHeating;
  return cools ? words.idle : words.notHeating;
}
