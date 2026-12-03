import type { ForecastDay, Language } from "@meetsanctum/app-sdk";

import type { DaySummary } from "./summary.js";
import type { en } from "./words.en.js";
import { weatherWords } from "./words.js";

// Today's measures on Weather's page: what falls, the wind, the UV index and
// the humidity, each a number with one short line under it.

/** What falls today: rain in millimetres, or snow in centimetres. */
export type Fall = { kind: "rain" | "snow"; amount: number | null };

// A centimetre of snow is about 1.4 mm of water, as Open-Meteo counts it
// (7 cm to 10 mm).
const waterMmPerSnowCm = 10 / 7;

/**
 * What falls on a day. It is snow when at least half of the day's water
 * falls as snow, and rain otherwise, a day without amounts included.
 */
export function fallOf(day: ForecastDay | undefined): Fall {
  const water = day?.precipitationSumMm ?? null;
  const snow = day?.snowfallSumCm ?? null;
  if (
    snow !== null &&
    snow > 0 &&
    snow * waterMmPerSnowCm >= (water ?? 0) / 2
  ) {
    return { kind: "snow", amount: snow };
  }
  return { kind: "rain", amount: water };
}

/**
 * The line under what falls, in a language: until when, or from when, by
 * the day's summary, and whether any has fallen where no more comes. Empty
 * where the forecast has no hours to tell, or no total to say whether any
 * fell.
 */
export function fallLine(
  language: Language,
  fall: Fall,
  summary: DaySummary | null,
  time: (instant: string) => string,
) {
  const words = weatherWords[language];
  if (!summary) return "";
  if (summary.kind === "wet-until") {
    return words.fallsUntilTime(time(summary.until));
  }
  if (summary.kind === "wet") return words.fallsAllDay;
  if (summary.kind === "dry-until") {
    return words.fallsFromTime(time(summary.until));
  }
  if (fall.amount === null) return "";
  return fall.amount > 0 ? words.noMoreToday : words.noneToday;
}

/** One of eight directions, by its entry in the words modules. */
export type Direction = keyof typeof en.directions;

const compass: readonly Direction[] = [
  "north",
  "northEast",
  "east",
  "southEast",
  "south",
  "southWest",
  "west",
  "northWest",
];

/** Where the wind comes from, as one of eight directions, such as west for 270°. */
export function windFrom(degrees: number) {
  return compass[Math.round((((degrees % 360) + 360) % 360) / 45) % 8]!;
}

/**
 * The line under the wind's speed, in a language, with what is known of
 * where it comes from and its gusts. Beside the gusts the direction is a
 * compass point, such as "SW, gusts 22", since a small card has no room for
 * both in words.
 */
export function windLine(
  language: Language,
  wind: {
    windDirection: number | null;
    windGustsKmh: number | null;
  },
) {
  const words = weatherWords[language];
  const from =
    wind.windDirection === null ? null : windFrom(wind.windDirection);
  const gusts =
    wind.windGustsKmh === null ? null : Math.round(wind.windGustsKmh);
  if (from && gusts !== null) {
    return words.pointAndGusts(words.points[from], gusts);
  }
  if (from) return words.directions[from];
  return gusts === null ? "" : words.gusts(gusts);
}

/** How strong a UV index is, by the World Health Organization's levels. */
export type UvLevel = "low" | keyof typeof en.uvUpTo;

export function uvLevel(index: number): UvLevel {
  const whole = Math.round(index);
  if (whole <= 2) return "low";
  if (whole <= 5) return "moderate";
  if (whole <= 7) return "high";
  if (whole <= 10) return "veryHigh";
  return "extreme";
}

/** The line under the UV index, in a language, from the day's highest: "Low all day", or how high it gets, such as "Up to very high". */
export function uvLine(language: Language, max: number | null | undefined) {
  if (max === null || max === undefined) return "";
  const words = weatherWords[language];
  const level = uvLevel(max);
  return level === "low" ? words.uvLowAllDay : words.uvUpTo[level];
}
