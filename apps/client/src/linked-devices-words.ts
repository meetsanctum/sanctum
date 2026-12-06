import type { Language } from "@meetsanctum/app-sdk";
import {
  calendarDaysBetween,
  type HomeClock,
} from "@meetsanctum/app-sdk/clock";
import type { ClientInfo, PersonInfo } from "@meetsanctum/auth-protocol";

import { elapsedText } from "./elapsed-text";
import { de } from "./linked-devices-words.de";
import { en } from "./linked-devices-words.en";

/** What Settings → Linked Devices says, and platforms' names, by language. */
export const linkedDevicesWords = { en, de };

/** Whose a device is, as its line and its Details say it. */
export function whoseText(
  language: Language,
  client: ClientInfo,
  person: PersonInfo | undefined,
) {
  const words = linkedDevicesWords[language];
  return client.kind === "shared"
    ? words.shared
    : (person?.name ?? words.personal);
}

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
  if (!lastSeenAt) return words.neverSeen;
  return elapsedText(
    clock,
    lastSeenAt,
    now,
    {
      justNow: words.seenJustNow,
      minutesAgo: words.seenMinutesAgo,
      hoursAgo: words.seenHoursAgo,
      on: words.seenOn,
    },
    language,
  );
}

// The day a device was last seen, in the home's zone: the time of day is
// never said, since shared screens show it.
function usedDay(
  clock: HomeClock,
  client: ClientInfo,
  now: Date,
): "never" | "today" | "yesterday" | Date {
  if (!client.lastSeenAt) return "never";
  const seen = new Date(client.lastSeenAt);
  const days = calendarDaysBetween(
    seen.getTime(),
    now.getTime(),
    clock.timeZone,
  );
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return seen;
}

function dayIn(clock: HomeClock, language: Language, day: Date) {
  return (
    clock.language === language ? clock : clock.inLanguage(language)
  ).dayText(day);
}

/**
 * When a device was last used, to the day: never a time of day, in the
 * language of the surrounding copy. This device and one connected now say
 * so, as a person's page lists their devices.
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
  return dayUsedText(clock, client, now, language);
}

/**
 * When a device was last seen, in its row of Linked Devices: to the day,
 * never a time of day, since a shared screen shows the list. One in use
 * now, this one or one connected, was seen today. A device without the
 * app says such devices aren't allowed while they aren't.
 */
export function listSeenText(
  clock: HomeClock,
  client: ClientInfo,
  now = new Date(),
  displaysOff = false,
) {
  const words = linkedDevicesWords[clock.language];
  if (client.transport === "display" && displaysOff) {
    return words.withoutApp.listOff;
  }
  if (client.current || client.connectedSince) return words.seenToday;
  const day = usedDay(clock, client, now);
  if (day === "never") return words.neverSeen;
  if (day === "today") return words.seenToday;
  if (day === "yesterday") return words.seenYesterday;
  return words.seenOn(clock.dayText(day));
}

function dayUsedText(
  clock: HomeClock,
  client: ClientInfo,
  now: Date,
  language: Language,
) {
  const words = linkedDevicesWords[language].used;
  const day = usedDay(clock, client, now);
  if (day === "never") return words.never;
  if (day === "today") return words.today;
  if (day === "yesterday") return words.yesterday;
  return words.on(dayIn(clock, language, day));
}

/**
 * Last seen, in a device's Details, once someone opens them: Now while it is
 * connected or is this device, else counted back from now ("2 minutes ago"),
 * then the day after a day; never a time of day.
 */
export function lastSeenFact(
  clock: HomeClock,
  client: ClientInfo,
  now = new Date(),
  displaysOff = false,
) {
  const words = linkedDevicesWords[clock.language];
  if (client.transport === "display" && displaysOff) {
    return words.withoutApp.off;
  }
  if (client.current || client.connectedSince) return words.facts.now;
  if (!client.lastSeenAt) return words.facts.never;
  return elapsedText(clock, client.lastSeenAt, now, {
    ...words.facts,
    on: (day) => day,
  });
}
