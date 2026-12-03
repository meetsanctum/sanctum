import type { HomeClock } from "@meetsanctum/app-sdk/clock";

import { de } from "./device-page-words.de";
import { en } from "./device-page-words.en";

/** What a device's detail, menu, dialogs and line say, by language. */
export const devicePageWords = { en, de };

const minute = 60_000;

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
  const ago = now.getTime() - new Date(lastSeenAt).getTime();
  if (ago < 2 * minute) return words.updatedJustNow;
  if (ago < 60 * minute) {
    return words.updatedMinutesAgo(Math.floor(ago / minute));
  }
  if (ago < 24 * 60 * minute) {
    return words.updatedHoursAgo(Math.floor(ago / (60 * minute)));
  }
  return words.updatedOn(clock.dayText(new Date(lastSeenAt)));
}
