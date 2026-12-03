import type { Language } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";

import { contactWords } from "./contact-words";
import {
  comingsOn,
  countedWeekHeadline,
  joinedSpans,
  onWithin,
  sensedWeekHeadline,
  type Day,
  type Span,
} from "./device-history-data";
import { historyWords } from "./device-history-words";
import { sensorWords } from "./sensor-words";

// What a contact sensor's page says, from the spans and days core History
// gives (device-history-data.ts): open as on, closed as off, and nothing
// known while it was offline or before it said anything. What takes a home
// clock says it in the clock's language.

/**
 * The line under the headline, which says what the band shows on its own:
 * "Opened 6 times, 14 min in all, the last at 13:52". An opening is a
 * change from closed to open within the day: one that was already open
 * when the day began, or whose start was not seen, adds to the time and
 * not to the count. "Not opened" is said only of a day known throughout.
 */
export function contactSentence(
  clock: HomeClock,
  spans: readonly Span[],
  from: number,
  now: number,
) {
  const words = contactWords[clock.language];
  const { on, known } = onWithin(spans, from, now);
  const whole = (now - from) / 1000;
  const joined = joinedSpans(spans);
  const last = [...joined].reverse().find((span) => span.on);
  if (!last) {
    if (known === 0) return sensorWords[clock.language].nothingRead;
    return known >= whole ? words.notOpenedInDay : words.notSeenOpenInDay;
  }
  const isOpenNow = last === joined.at(-1) && last.to >= now;
  if (on >= whole && isOpenNow) return words.openWholeTime;
  const openings = comingsOn(joined);
  if (openings.length === 0) {
    return isOpenNow
      ? words.openInAll(on)
      : words.openInAllUntil(on, clock.timeText(last.to));
  }
  return isOpenNow
    ? words.openedNow(openings.length, on, clock.timeText(last.from))
    : words.openedLast(
        openings.length,
        on,
        clock.timeText(openings.at(-1)!.from),
      );
}

/** What a span is, as the band's readout and a screen reader say it. */
export function contactSpanText(language: Language, span: Span) {
  const history = historyWords[language];
  if (span.offline) return history.offline;
  if (!span.known) return history.notKnown;
  const words = contactWords[language];
  return span.on ? words.open : words.closed;
}

/**
 * What the last 7 days come to: about how long it was open a day, over the
 * days that have ended; until one has, how long today; or since when it
 * has not been open.
 */
export function contactWeekHeadline(
  clock: HomeClock,
  days: readonly Day[],
  now: number,
) {
  const words = contactWords[clock.language];
  return sensedWeekHeadline(clock, days, now, {
    aDay: words.openADay,
    today: words.openToday,
    none: neverOpened(clock, days, now),
  });
}

// "Not opened" is said only of days known throughout, from the first day
// anything is known of.
function neverOpened(clock: HomeClock, days: readonly Day[], now: number) {
  const firstKnown = days.find((day) => day.known > 0);
  const isKnownThroughout =
    firstKnown !== undefined &&
    days
      .filter((day) => day.start >= firstKnown.start)
      .every(
        (day) =>
          day.known >=
          (Math.min(clock.startOfDay(day.start, -1), now) - day.start) / 1000,
      );
  const words = contactWords[clock.language];
  return isKnownThroughout ? words.notOpenedWeek : words.notSeenOpenWeek;
}

/** How often it opened, as a column's readout and a headline say it. */
export const openedTimes = (language: Language, count: number) =>
  contactWords[language].openedTimes(count);

/**
 * What a door's last 7 days come to: about how often it opened a day, over
 * the days that have ended; while that is less than once a day, how often
 * in all; or since when it has not been opened.
 */
export function doorWeekHeadline(
  clock: HomeClock,
  days: readonly Day[],
  now: number,
) {
  const words = contactWords[clock.language];
  return countedWeekHeadline(clock, days, now, {
    aDay: words.openedADay,
    times: words.openedTimesIn,
    none: neverOpened(clock, days, now),
  });
}
