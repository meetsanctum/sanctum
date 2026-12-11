import {
  sensorMeasures,
  type DeviceInfo,
  type Language,
  type SensorMeasure,
  type TemperatureUnit,
} from "@meetsanctum/app-sdk";
import {
  formatLightLevelRange,
  formatTemperatureRange,
  type Tile,
} from "@meetsanctum/ui-sdk";

import { tileWords } from "./tile-words";
import type { Devices } from "./use-devices";

// What sensors read, as a room's page and its line on Home, a sensor's
// tile, the Environment category and the dashboard's status say it. The
// summaries leave out the sensors the household left out of them.

/** One measure of some sensors: its value, or its lowest and highest across them. */
export type Reading = {
  measure: SensorMeasure;
  /** Such as "21.5°", "19.5 – 21.5°" or "48%". */
  text: string;
  /** As a screen reader says it, such as "19.5 to 21.5°". */
  spoken: string;
};

/**
 * What the Environment category and the home's status range across the home:
 * a light level across it says nothing, since one room is dark while
 * another is bright.
 */
export const climateMeasures = ["temperature", "humidity"] as const;

/**
 * What some sensors read now, measure by measure, as a room's page, a
 * sensor's tile, the Environment category and the dashboard's status say it.
 * Humidity is in whole percent, as temperatures are in tenths of a degree;
 * a light level is in lux.
 */
export function readingsOf(
  language: Language,
  readings: readonly Tile["readings"][],
  unit: TemperatureUnit,
  measures: readonly SensorMeasure[] = sensorMeasures,
): Reading[] {
  const words = tileWords[language];
  return measures.flatMap((measure) => {
    const values = readings.flatMap((each) => {
      const value = each?.[measure];
      return value === undefined ? [] : [value];
    });
    if (values.length === 0) return [];
    const [min, max] = [Math.min(...values), Math.max(...values)];
    let text: string;
    if (measure === "temperature") {
      text = formatTemperatureRange(min, max, unit, {
        compact: true,
        language,
      });
    } else if (measure === "illuminance") {
      text = formatLightLevelRange(min, max, language);
    } else {
      text = words.humidity(Math.round(min), Math.round(max));
    }
    const [low, high] = text.split(/\s*–\s*/);
    const spoken = high === undefined ? text : words.spokenRange(low!, high);
    return [{ measure, text, spoken }];
  });
}

/** What some sensors read now in a line, such as "21.5° · 48%"; empty when they read nothing. */
export function readingsText(
  language: Language,
  readings: readonly Tile["readings"][],
  unit: TemperatureUnit,
  measures?: readonly SensorMeasure[],
) {
  return readingsOf(language, readings, unit, measures)
    .map((each) => each.text)
    .join(" · ");
}

/**
 * The tiles a room's or the home's summary counts: all but the sensors the
 * household left out of them, as one on a heating pipe, whose readings are
 * not the room's.
 */
export const summarized = (tiles: readonly Tile[]) =>
  tiles.filter((tile) => tile.inRoomSummaries !== false);

/** The readings of the sensors among some tiles that answer and that summaries count. */
export const sensorReadings = (tiles: readonly Tile[]) =>
  summarized(tiles).flatMap((tile) =>
    tile.kind === "sensor" && tile.readings && !tile.disabled
      ? [tile.readings]
      : [],
  );

/**
 * Whether a device reads what a room's and the home's summaries count, a
 * temperature or a humidity, so the household may leave it out of them.
 */
export const readsClimate = (device: Pick<DeviceInfo, "capabilities">) =>
  device.capabilities.some(
    (capability) =>
      capability.kind === "sensor" &&
      (climateMeasures as readonly SensorMeasure[]).includes(
        capability.features.measures,
      ),
  );

/** The unit the home shows temperatures in. */
export const unitOf = (devices: Pick<Devices, "places">) =>
  devices.places?.home.temperatureUnit ?? "celsius";

/** Humidity a room's line leaves out, as neither too dry nor too damp: 30 to 60%. */
export const comfortableHumidity = { lowest: 30, highest: 60 } as const;

/**
 * What a room's line says of its sensors: its temperature, always, and its
 * humidity only while any sensor reads it below 30% or above 60%, as it is
 * shown, in whole percent. Never its light level.
 */
export function roomLineReadings(
  language: Language,
  tiles: readonly Tile[],
  unit: TemperatureUnit,
) {
  const readings = sensorReadings(tiles);
  const [temperature] = readingsOf(language, readings, unit, ["temperature"]);
  const uncomfortable = readings.some((each) => {
    if (each?.humidity === undefined) return false;
    const value = Math.round(each.humidity);
    return (
      value < comfortableHumidity.lowest || value > comfortableHumidity.highest
    );
  });
  const [humidity] = uncomfortable
    ? readingsOf(language, readings, unit, ["humidity"])
    : [];
  return { temperature, humidity };
}
