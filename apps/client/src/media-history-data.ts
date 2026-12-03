import type { Language } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";

import {
  durationText,
  durationWeekHeadline,
  joinedSpans,
  onWithin,
  spanTimes,
  type Day,
  type Span,
} from "./device-history-data";
import { historyWords } from "./device-history-words";
import { mediaWords } from "./media-words";

// What a media player's History says, from the spans and days core History
// gives (device-history-data.ts): playing as on, and for a player with
// power, whether it was on, playing or not. It says how long it played,
// never what or how loud, which history doesn't keep. What takes a home
// clock says it in the clock's language.

/** How long it was on, playing or not, from `from` until `to`, in seconds. */
export function poweredWithin(
  spans: readonly Span[],
  from: number,
  to: number,
) {
  let on = 0;
  for (const span of spans) {
    if (!span.known || !span.powered) continue;
    on += Math.max(0, Math.min(span.to, to) - Math.max(span.from, from));
  }
  return on / 1000;
}

/**
 * What the last 24 hours come to: how long it played, or since when
 * nothing has.
 */
export function playedHeadline(
  clock: HomeClock,
  spans: readonly Span[],
  from: number,
  to: number,
) {
  const words = mediaWords[clock.language];
  const { on, known } = onWithin(spans, from, to);
  if (on > 0) return words.played(on);
  const first = spans.find((span) => span.known);
  if (known === 0 || !first) return historyWords[clock.language].notKnownYet;
  return first.from > from + 60_000
    ? words.nothingPlayedSince(clock.timeText(first.from))
    : words.nothingPlayed;
}

/**
 * The line under the headline. Offline now, since when. A player with
 * power: how long it was on, playing or not. One without: since when it has
 * been playing, when it last played within the day, or on which day of the
 * week it last did; nothing where it hasn't all week.
 */
export function mediaSentence(
  clock: HomeClock,
  spans: readonly Span[],
  days: readonly Day[],
  from: number,
  now: number,
  hasPower: boolean,
) {
  const words = mediaWords[clock.language];
  const joined = joinedSpans(spans).filter(
    (span) => span.to > span.from || span.to >= now,
  );
  const latest = joined.at(-1);
  if (latest?.offline) {
    return latest.from > from
      ? words.offlineSince(clock.timeText(latest.from))
      : words.offlineWholeTime;
  }
  if (!joined.some((span) => span.known)) return null;
  if (hasPower) {
    const on = poweredWithin(spans, from, now);
    if (on > 0) return words.onFor(on);
    if (latest?.powered !== false) return null;
    let since = latest.from;
    for (let i = joined.length - 2; i >= 0; i--) {
      const previous = joined[i]!;
      if (previous.powered !== false || previous.to !== since) break;
      since = previous.from;
    }
    return since > from
      ? words.offSince(clock.timeText(since))
      : words.offWholeTime;
  }
  const played = [...joined].reverse().find((span) => span.on);
  if (played && played === latest && played.to >= now) {
    return played.from > from
      ? words.playingSince(clock.timeText(played.from))
      : words.playingWholeTime;
  }
  if (played) return words.lastPlayed(spanTimes(clock, played, now));
  const today = clock.startOfDay(now);
  const lastDay = [...days]
    .reverse()
    .find((day) => day.start !== today && day.on > 0);
  return lastDay ? words.lastPlayedOn(clock.weekdayText(lastDay.start)) : null;
}

/** What a span is, as the band's readout and a screen reader say it. */
export function mediaSpanText(language: Language, span: Span) {
  const history = historyWords[language];
  const words = mediaWords[language];
  if (span.offline) return history.offline;
  if (!span.known) return history.notKnown;
  if (span.on) return words.playing;
  if (span.powered === undefined) return words.notPlaying;
  return span.powered ? words.on : words.off;
}

/**
 * About how long a day it played, in seconds, near enough to read at a
 * glance: to the minute under 10 minutes, to 5 minutes above.
 */
function aboutSeconds(seconds: number) {
  const minutes = Math.round(seconds / 60);
  return minutes < 10 ? seconds : Math.round(minutes / 5) * 5 * 60;
}

/** That, as it reads in a sentence: "under a minute", "2 h 25 min". */
export const aboutDuration = (language: Language, seconds: number) =>
  durationText(language, aboutSeconds(seconds));

/**
 * What the last 7 days come to: about how long it played a day, over the
 * days that have ended; until one has, how long today; or since when
 * nothing has played.
 */
export function playedWeekHeadline(
  clock: HomeClock,
  days: readonly Day[],
  now: number,
) {
  const words = mediaWords[clock.language];
  return durationWeekHeadline(clock, days, now, {
    average: (seconds) => words.playedADay(aboutSeconds(seconds)),
    today: words.playedToday,
    // "All week" only of a week known throughout; otherwise since the
    // first day anything is known of.
    none: (known, today) =>
      days.every(
        (day) =>
          day.known >=
          (Math.min(clock.startOfDay(day.start, -1), now) - day.start) / 1000,
      )
        ? words.nothingPlayedWeek.allWeek
        : known[0]!.start === today
          ? words.nothingPlayedWeek.today
          : words.nothingPlayedWeek.since(clock.weekdayText(known[0]!.start)),
  });
}
