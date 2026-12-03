import type { Language, TemperatureUnit } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { formatTemperature, number } from "@meetsanctum/ui-sdk";

import { weatherWords } from "../words";

// How Weather's page writes temperatures, percentages, times and days:
// whole degrees in the unit the home shows, numbers as the screen's
// language writes them, and times as the home writes them, 16:00 or
// 4:00 PM, in the time zone the forecast or the sun was fetched in.

/** Whole degrees, as a forecast shows them, the unit clear from the page; a dash while there is none. */
export function degrees(
  language: Language,
  celsius: number | null,
  unit: TemperatureUnit,
) {
  return formatTemperature(celsius, unit, {
    compact: true,
    whole: true,
    language,
  });
}

/** A whole percentage, such as 80% or, in German, 80 %. */
export function percent(language: Language, value: number) {
  return number(language, Math.round(value) / 100, { style: "percent" });
}

/** A time of day, such as 16:00, or 4:00 PM with 12 hours. */
export function timeAt(clock: HomeClock, instant: string, timeZone: string) {
  return clock.withTimeZone(timeZone).timeText(Date.parse(instant));
}

/** A column's time in the forecast zone, with whole hours shortened to 4 PM in 12-hour mode. */
export function hourLabel(clock: HomeClock, instant: string) {
  const at = Date.parse(instant);
  return clock.hourCycle === "12h" && clock.parts(at).minute === 0
    ? clock.hourText(at)
    : clock.timeText(at);
}

/** The short weekday of an instant, such as Tue. */
export function weekdayAt(clock: HomeClock, instant: string) {
  return clock.weekdayText(Date.parse(instant));
}

/** The short weekday of one of the home's dates, such as Tue for 2026-11-17. */
export function weekdayOf(clock: HomeClock, date: string) {
  return clock.withTimeZone("UTC").weekdayText(Date.parse(`${date}T12:00:00Z`));
}

/**
 * When the forecast was fetched, in a language: its time, and its day too
 * once that isn't the home's today, so one kept while offline says how old
 * it is.
 */
export function updatedWords(
  language: Language,
  clock: HomeClock,
  updatedAt: string,
  timeZone: string,
  now: Date,
) {
  const words = weatherWords[language];
  const there = clock.inLanguage(language).withTimeZone(timeZone);
  const at = Date.parse(updatedAt);
  const time = there.timeText(at);
  return there.date(at) === there.date(now)
    ? words.updatedAt(time)
    : words.updatedOn(there.dayText(at), time);
}
