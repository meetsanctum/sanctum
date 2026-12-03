import type { Language } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";

const minute = 60_000;

/** The age of a timestamp, in the words of the label that uses it. */
export function elapsedText(
  clock: HomeClock,
  timestamp: string,
  now: Date,
  words: {
    justNow: string;
    minutesAgo: (minutes: number) => string;
    hoursAgo: (hours: number) => string;
    on: (day: string) => string;
  },
  language: Language = clock.language,
) {
  const at = new Date(timestamp);
  const ago = now.getTime() - at.getTime();
  if (ago < 2 * minute) return words.justNow;
  if (ago < 60 * minute) return words.minutesAgo(Math.floor(ago / minute));
  if (ago < 24 * 60 * minute) {
    return words.hoursAgo(Math.floor(ago / (60 * minute)));
  }
  const dateClock =
    clock.language === language ? clock : clock.inLanguage(language);
  return words.on(dateClock.dayText(at));
}
