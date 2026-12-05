import type { Language } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";

import {
  joinedSpans,
  onWithin,
  sensedWeekHeadline,
  type Day,
  type Span,
} from "./device-history-data";
import { historyWords } from "./device-history-words";
import { motionWords } from "./motion-words";
import { sensorWords } from "./sensor-words";

// What a motion sensor's Motion page says, from the spans and days core
// History gives (device-history-data.ts): motion as on, quiet as off, and
// nothing known while it was offline or before it said anything. What takes
// a home clock says it in the clock's language.

/**
 * The line under the headline, which says what the band shows on its own:
 * "6 h 29 min of motion, the last at 13:56", or while there is motion now,
 * since when.
 */
export function motionSentence(
  clock: HomeClock,
  spans: readonly Span[],
  from: number,
  now: number,
) {
  const words = motionWords[clock.language];
  const { on, known } = onWithin(spans, from, now);
  if (known === 0) return sensorWords[clock.language].nothingRead;
  if (on === 0) return words.noMotionInDay;
  const joined = joinedSpans(spans);
  const last = [...joined].reverse().find((span) => span.on)!;
  return last === joined.at(-1) && last.to >= now
    ? words.motionSince(on, clock.timeText(last.from))
    : words.motionLast(on, clock.timeText(last.to));
}

/**
 * A room's spans from its motion sensors' (Security's overview): motion
 * while any of them saw it, quiet while any was known and none saw motion,
 * and nothing known while none was, offline while all of them were.
 */
export function roomSpans(
  sensors: readonly (readonly Span[])[],
  from: number,
  to: number,
): Span[] {
  const cuts = new Set([from, to]);
  for (const spans of sensors) {
    for (const span of spans) {
      if (span.from > from && span.from < to) cuts.add(span.from);
      if (span.to > from && span.to < to) cuts.add(span.to);
    }
  }
  const times = [...cuts].sort((a, b) => a - b);
  const joined: Span[] = [];
  for (const [index, start] of times.slice(0, -1).entries()) {
    const here = sensors.flatMap((spans) => {
      const found = spans.find((span) => span.from <= start && start < span.to);
      return found ? [found] : [];
    });
    const known = here.some((span) => span.known);
    joined.push({
      from: start,
      to: times[index + 1]!,
      known,
      offline:
        !known &&
        here.length > 0 &&
        here.length === sensors.length &&
        here.every((span) => span.offline),
      on: here.some((span) => span.known && span.on),
      brightness: null,
      colour: "#ffffff",
    });
  }
  return joinedSpans(joined);
}

/** What a span is, as the band's readout and a screen reader say it. */
export function motionSpanText(language: Language, span: Span) {
  const history = historyWords[language];
  if (span.offline) return history.offline;
  if (!span.known) return history.notKnown;
  const words = motionWords[language];
  return span.on ? words.motion : words.quiet;
}

/**
 * What the last 7 days come to: about how long there was motion a day,
 * over the days that have ended; until one has, how long there has been
 * motion today; or since when there has been none.
 */
export function motionWeekHeadline(
  clock: HomeClock,
  days: readonly Day[],
  now: number,
) {
  const history = historyWords[clock.language];
  return sensedWeekHeadline(clock, days, now, {
    aDay: history.aboutADay,
    today: history.durationToday,
    none: motionWords[clock.language].noMotionWeek,
  });
}
