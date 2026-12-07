import type { SensorMeasure } from "./devices.js";

// What a reading can be, by what it measures, in its standard unit. A device
// that reports something beyond that, such as a humidity of −2 % or a
// temperature below absolute zero, says its sensor has failed, as many do
// with a value no room could have. Such a reading is no reading at all: the
// core keeps the part with none and an error, until a good one comes, so no
// screen, history or rule takes it for the room's.

/**
 * The readings a measure can have. A temperature runs far beyond any room,
 * floor or radiator, and below freezing for a reading outdoors or in a cold
 * garage, as a thermostat's do; a light level up to full sunlight.
 */
export const readingRanges: Readonly<
  Record<SensorMeasure, { readonly min: number; readonly max: number }>
> = {
  temperature: { min: -50, max: 100 },
  humidity: { min: 0, max: 100 },
  illuminance: { min: 0, max: 200_000 },
};

/** Whether a measure can read this value. */
export function isPossibleReading(measure: SensorMeasure, value: number) {
  const range = readingRanges[measure];
  return Number.isFinite(value) && value >= range.min && value <= range.max;
}

/**
 * A reported state with an impossible reading taken out, and whether it had
 * one: a thermostat's temperature it goes by becomes null, and a sensor's
 * state, which is its reading alone, becomes none. Only numbers are judged:
 * anything else is the kind's schema to refuse.
 */
export function withoutImpossibleReadings(
  kind: string,
  features: unknown,
  state: unknown,
): { state: unknown; readingError: boolean } {
  if (typeof state !== "object" || state === null) {
    return { state, readingError: false };
  }
  const reported = state as Record<string, unknown>;
  const impossible = (measure: unknown, value: unknown) =>
    typeof measure === "string" &&
    measure in readingRanges &&
    typeof value === "number" &&
    !isPossibleReading(measure as SensorMeasure, value);
  if (kind === "sensor") {
    const measure = (features as { measures?: unknown } | null)?.measures;
    return impossible(measure, reported.value)
      ? { state: null, readingError: true }
      : { state, readingError: false };
  }
  if (
    kind === "thermostat" &&
    impossible("temperature", reported.temperature)
  ) {
    return { state: { ...reported, temperature: null }, readingError: true };
  }
  return { state, readingError: false };
}
