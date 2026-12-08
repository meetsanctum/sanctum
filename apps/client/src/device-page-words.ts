import type { HomeClock } from "@meetsanctum/app-sdk/clock";

import { de } from "./device-page-words.de";
import { en } from "./device-page-words.en";
import { elapsedText } from "./elapsed-text";

/** What a device's detail, menu, dialogs and line say, by language. */
export const devicePageWords = { en, de };

/**
 * When a device last said something, as the header of a sensor's detail
 * says it, in the clock's language: "Updated 5 minutes ago".
 */
export function updatedText(
  clock: HomeClock,
  lastSeenAt: string,
  now = new Date(),
) {
  const words = devicePageWords[clock.language];
  return elapsedText(clock, lastSeenAt, now, {
    justNow: words.updatedJustNow,
    minutesAgo: words.updatedMinutesAgo,
    hoursAgo: words.updatedHoursAgo,
    on: words.updatedOn,
  });
}

/**
 * When a washing machine, a dryer or a dishwasher finished, in the home's
 * zone: "Finished at 14:32", or the day before, which 12 hours of Finished
 * can reach, "Finished yesterday at 22:10".
 */
export function finishedText(
  clock: HomeClock,
  finishedAt: string,
  now = new Date(),
) {
  const words = devicePageWords[clock.language].finished;
  const time = clock.timeText(new Date(finishedAt));
  return clock.date(new Date(finishedAt)) === clock.date(now)
    ? words.at(time)
    : words.yesterdayAt(time);
}
