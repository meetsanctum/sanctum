import type { Language } from "@meetsanctum/app-sdk";
import {
  calendarDaysBetween,
  type HomeClock,
} from "@meetsanctum/app-sdk/clock";
import type { ClientInfo } from "@meetsanctum/auth-protocol";

import { de } from "./linked-devices-words.de";
import { en } from "./linked-devices-words.en";

/** What Settings → Linked Devices says, and platforms' names, by language. */
export const linkedDevicesWords = { en, de };

const minute = 60_000;

// When a client was last seen, in the language of the surrounding copy.
// A client that never used its token, such as a shared device whose token
// was lost on the way, is marked as never seen.
export function seenText(
  clock: HomeClock,
  lastSeenAt: string | null,
  now = new Date(),
  language: Language = clock.language,
) {
  const words = linkedDevicesWords[language];
  if (!lastSeenAt) {
    return words.neverSeen;
  }
  const ago = now.getTime() - new Date(lastSeenAt).getTime();
  if (ago < 2 * minute) {
    return words.seenJustNow;
  }
  if (ago < 60 * minute) {
    return words.seenMinutesAgo(Math.floor(ago / minute));
  }
  if (ago < 24 * 60 * minute) {
    return words.seenHoursAgo(Math.floor(ago / (60 * minute)));
  }
  const dateClock =
    clock.language === language ? clock : clock.inLanguage(language);
  return words.seenOn(dateClock.dayText(new Date(lastSeenAt)));
}

/**
 * When a device was last used, to the day: never a time of day, in the
 * language of the surrounding copy.
 */
export function usedText(
  clock: HomeClock,
  client: ClientInfo,
  now = new Date(),
  language: Language = clock.language,
) {
  const words = linkedDevicesWords[language].used;
  if (client.current) return words.current;
  if (client.connectedSince) return words.connected;
  if (!client.lastSeenAt) return words.never;
  const seen = new Date(client.lastSeenAt);
  const days = calendarDaysBetween(
    seen.getTime(),
    now.getTime(),
    clock.timeZone,
  );
  if (days <= 0) return words.today;
  if (days === 1) return words.yesterday;
  const dateClock =
    clock.language === language ? clock : clock.inLanguage(language);
  return words.on(dateClock.dayText(seen));
}
