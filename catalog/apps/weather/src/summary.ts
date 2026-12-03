import type { Forecast, Language } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";

import { condition, isWet, type Sky } from "./conditions.js";
import { hoursLeftToday, weatherNow } from "./hours.js";
import { weatherWords } from "./words.js";

// The rest of the home's day in one sentence, from its hours: whether
// something falls now and until when, on and off where it pauses on the
// way, or from when, and otherwise what the sky mostly does. It follows the forecast's own weather codes, as the
// page's icons do, and says nothing without known hours through the end of
// today.

const hourMs = 3_600_000;

export type DaySummary =
  /** It falls now, until an hour of today, with dry hours between or none. */
  | { kind: "wet-until"; sky: Sky; until: string; hasBreaks: boolean }
  /** It falls now and to the day's end, with dry hours between or none. */
  | { kind: "wet"; sky: Sky; hasBreaks: boolean }
  /** Nothing falls now, but from an hour of today on it does. */
  | { kind: "dry-until"; until: string; sky: Sky }
  /** Nothing falls in the hours left: the sky they mostly have. */
  | { kind: "dry"; sky: Sky };

export function daySummary(
  clock: HomeClock,
  forecast: Forecast,
  now = clock.now(),
): DaySummary | null {
  const hours = hoursLeftToday(clock, forecast, now);
  if (hours.length === 0) return null;
  // A kept forecast may end partway through today. Its remaining hours
  // cannot say what happens for the rest of the day.
  const there = clock.withTimeZone(forecast.timeZone);
  const end = Date.parse(hours.at(-1)!.time) + hourMs;
  if (there.date(end) === there.date(now)) return null;
  // The hour it is has the weather now, as the page says it.
  const codes = hours.map((hour, index) =>
    index === 0 ? weatherNow(forecast, now).weatherCode : hour.weatherCode,
  );
  const first = codes[0] ?? null;
  if (first === null || codes.includes(null)) return null;
  const skyOf = (code: number | null) => condition(code).sky;

  if (isWet(first)) {
    // It is dry only after the last hour something falls: a dry hour before
    // that is a break, which the sentence says as on and off.
    const dry = codes.reduce<number>(
      (end, code, index) => (isWet(code) ? index + 1 : end),
      0,
    );
    const hasBreaks = codes.slice(0, dry).some((code) => !isWet(code));
    return dry === codes.length
      ? { kind: "wet", sky: skyOf(first), hasBreaks }
      : {
          kind: "wet-until",
          sky: skyOf(first),
          until: hours[dry]!.time,
          hasBreaks,
        };
  }
  const wet = codes.findIndex(isWet);
  if (wet !== -1) {
    return {
      kind: "dry-until",
      until: hours[wet]!.time,
      sky: skyOf(codes[wet]!),
    };
  }
  // The sky most of the hours left have; of two as common, the earlier.
  const counts = new Map<Sky, number>();
  for (const code of codes) {
    if (code === null) continue;
    counts.set(skyOf(code), (counts.get(skyOf(code)) ?? 0) + 1);
  }
  const [most] = [...counts].sort(([, a], [, b]) => b - a);
  return { kind: "dry", sky: most![0] };
}

/** The summary as a sentence in a language, with its hour written by `time`, as the device writes times. */
export function summarySentence(
  language: Language,
  summary: DaySummary,
  time: (instant: string) => string,
) {
  const words = weatherWords[language];
  const sky = words.conditions[summary.sky];
  switch (summary.kind) {
    case "wet":
      return summary.hasBreaks
        ? words.fallsOnAndOffForTheDay(sky)
        : words.fallsForTheDay(sky);
    case "wet-until":
      return summary.hasBreaks
        ? words.fallsOnAndOffUntil(sky, time(summary.until))
        : words.fallsUntil(sky, time(summary.until));
    case "dry-until":
      return words.dryUntil(
        time(summary.until),
        words.laterConditions[summary.sky],
      );
    case "dry":
      return words.dryForTheDay(sky);
  }
}
