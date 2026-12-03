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
