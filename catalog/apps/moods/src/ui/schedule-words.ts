import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { list } from "@meetsanctum/ui-sdk";

import {
  day,
  formatMinute,
  isOvernight,
  lengthOf,
  spanAt,
  type Span,
} from "../schedules/times.js";
import type { MoodsWords, Said } from "../words";
import type { RoomSchedule } from "./schedules";

// The words Moods' pages use for a room's schedule and for what turning
// its lights on brings, from Moods' words in the screen's language, apart
// from the pages so they can be checked on their own.

/** The minute of the day it is at an instant on the home's clock. */
export function minuteOfDay(clock: HomeClock, at: Date) {
  const { hour, minute } = clock.parts(at);
  return hour * 60 + minute;
}

/**
 * A minute of the day as the home writes it: 07:45, or 7:45 AM. The day's
 * end is 24:00, or 12:00 AM.
 */
export function minuteWords(clock: HomeClock, minute: number) {
  return clock.hourCycle === "24h"
    ? formatMinute(minute)
    : clock.wallTimeText(formatMinute(minute % day));
}

/** Midnight at the end of the day needs a day label in 12-hour time. */
export function endWords(words: MoodsWords, clock: HomeClock, minute: number) {
  const time = minuteWords(clock, minute);
  return minute === day && clock.hourCycle === "12h"
    ? words.nextDay(time)
    : time;
}

/** Such as "06:30 to 09:00", or "22:00 to 06:30, overnight". */
export function spanWords(words: MoodsWords, clock: HomeClock, span: Span) {
  return words.span(
    minuteWords(clock, span.start),
    endWords(words, clock, span.end),
    isOvernight(span) && span.end !== 0,
  );
}

/** Such as "1 hour", "45 minutes" or "3 hours 30 minutes". */
export function lengthWords(words: MoodsWords, span: Span) {
  const minutes = lengthOf(span);
  return words.length(Math.floor(minutes / 60), minutes % 60);
}

/** Such as "at 23:10 yesterday", "at 08:15 today" or "on 28 October". */
export function whenWords(
  { language, words }: Said,
  clock: HomeClock,
  at: Date,
  now: Date,
) {
  const time = clock.timeText(at);
  const date = clock.date(at);
  if (date === clock.date(now)) return words.today(time);
  // The day before's own date: a day can be 23 or 25 hours long.
  const yesterday = clock.date(clock.startOfDay(now.getTime(), 1));
  if (date === yesterday) return words.yesterday(time);
  return words.onDay(clock.inLanguage(language).longDayText(at));
}

/**
 * What turning a room's lights on brings now, as its page says under
 * Turning the lights on, by the rule Moods publishes (turn-on.ts).
 */
export function turnOnWords(options: {
  said: Said;
  schedule: RoomSchedule;
  /** The names of the room's moods, by id. */
  moodNames: ReadonlyMap<string, string>;
  /** The names of the lights, by device and capability. */
  lightName: (light: { device: string; capability: string }) => string;
  minute: number;
  now: Date;
  clock: HomeClock;
}) {
  const { said, schedule, moodNames, minute, now, clock } = options;
  const { words } = said;
  const holding = spanAt(schedule.scheduled, minute);
  const mood = holding && moodNames.get(holding.moodId);
  if (
    schedule.turnOn === "followSchedule" &&
    holding &&
    !holding.motion &&
    mood
  ) {
    return words.bringsMood(mood, endWords(words, clock, holding.end));
  }
  const snapshot = schedule.snapshot;
  if (!snapshot || snapshot.lights.length === 0) {
    return words.bringsEachLight;
  }
  const names = list(said.language, snapshot.lights.map(options.lightName));
  const when = whenWords(said, clock, new Date(snapshot.takenAt), now);
  return schedule.turnOn === "asTheyWere"
    ? words.bringsBackAsTheyWere(names, when)
    : words.bringsBackThatWereOn(names, when);
}
