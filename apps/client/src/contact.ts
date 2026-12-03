import type { Language } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { ContactShownAs, Tile } from "@meetsanctum/ui-sdk";

import { contactWords } from "./contact-words";

// What contact sensors say, in words: on a sensor's tile, in a room's line
// under its name, in the home's status and on Security's summary cards,
// one for the doors, one for the windows and one for the sensors shown as
// neither. A sensor is
// open, closed or not known: one that is offline, has gone quiet on its
// battery or has said nothing yet is not known, and is never counted as
// closed. So "All closed" needs a closed reading from every sensor, and
// open ones are counted even while others are not known. Their words are
// contact-words.*.ts': those that take a home clock are in its language.

const minute = 60_000;
const hour = 60 * minute;

/**
 * What a contact sensor says while it answers: "Closed", or for how long
 * it has been open, short enough for a tile ("Open since yesterday"), by
 * the home clock. One that has not said when it opened says only "Open".
 */
export function contactText(
  clock: HomeClock,
  open: boolean,
  changedAt: string | null,
  now: number,
) {
  const words = contactWords[clock.language];
  if (!open) return words.closed;
  const since = changedAt === null ? NaN : Date.parse(changedAt);
  if (Number.isNaN(since) || now - since < minute) return words.open;
  if (now - since < hour) {
    return words.openForMinutes(Math.floor((now - since) / minute));
  }
  if (since >= clock.startOfDay(now)) {
    return words.openSince(clock.timeText(since));
  }
  if (since >= clock.startOfDay(now, 1)) return words.openSinceYesterday;
  return words.openSince(clock.dayText(since));
}

/**
 * What a contact sensor's detail says now: as its tile while open, and
 * while closed since when, which a tile leaves out: "Closed since 13:56".
 */
export function contactNowText(
  clock: HomeClock,
  open: boolean,
  changedAt: string | null,
  now: number,
) {
  if (open) return contactText(clock, true, changedAt, now);
  const words = contactWords[clock.language];
  const since = changedAt === null ? NaN : Date.parse(changedAt);
  if (Number.isNaN(since) || now - since < minute) return words.closed;
  if (now - since < hour) {
    return words.closedForMinutes(Math.floor((now - since) / minute));
  }
  if (since >= clock.startOfDay(now)) {
    return words.closedSince(clock.timeText(since));
  }
  if (since >= clock.startOfDay(now, 1)) return words.closedSinceYesterday;
  return words.closedSince(clock.dayText(since));
}

/** How some contact sensors are: how many are open, closed and not known. */
export type Contacts = { open: number; closed: number; unknown: number };

/** What a contact sensor counts among: the doors, the windows, or the sensors shown as neither. */
export type ContactType = ContactShownAs | "contact";

const types: readonly ContactType[] = ["door", "window", "contact"];

/**
 * Each type in the order its card and its words come, in a language: what
 * its card and a sensor's detail page are called, and what a room's line
 * says while one or several of it are open.
 */
export const contactTypes = (language: Language) =>
  types.map((type) => ({ type, ...contactWords[language].types[type] }));

/** What a contact sensor's detail page is called, by what it is shown as. */
export const contactPageName = (language: Language, shownAs?: ContactShownAs) =>
  contactWords[language].types[shownAs ?? "contact"].page;

const typeOf = (tile: Tile): ContactType => tile.shownAs ?? "contact";

/**
 * The contact sensors among some tiles, all of them or those of one type,
 * or null when there is none.
 */
export function contactsOf(
  tiles: readonly Tile[],
  type?: ContactType,
): Contacts | null {
  const sensors = tiles.filter(
    (tile) =>
      tile.kind === "contact" && (type === undefined || typeOf(tile) === type),
  );
  if (sensors.length === 0) return null;
  const known = sensors.flatMap((tile) =>
    tile.contact && !tile.disabled ? [tile.contact] : [],
  );
  const open = known.filter((each) => each.open).length;
  return {
    open,
    closed: known.length - open,
    unknown: sensors.length - known.length,
  };
}

// What they say while none is open: nothing read, all closed, or how many
// are, while others are not known.
function closedText(language: Language, contacts: Contacts, all: string) {
  const words = contactWords[language];
  if (contacts.closed === 0) return words.noReadings;
  return contacts.unknown === 0 ? all : words.countClosed(contacts.closed);
}

/**
 * Contact sensors as the home's status counts them: "1 open", "All
 * closed", "2 closed" while others are not known, or "No readings". It
 * names none: a status tile has no room for a name.
 */
export function contactsStatus(language: Language, contacts: Contacts) {
  const words = contactWords[language];
  return contacts.open > 0
    ? words.countOpen(contacts.open)
    : closedText(language, contacts, words.allClosed);
}

// The one type some contact sensors' tiles are all of, or none for a mix.
function oneType(tiles: readonly Tile[]): ContactType | null {
  const types = new Set(tiles.map(typeOf));
  return types.size === 1 ? typeOf(tiles[0]!) : null;
}

/**
 * A place's contact sensors as its line says them, and whether any is
 * open. What is open is named where it is all doors or all windows: "Door
 * open", "2 windows open"; contact sensors and a mix are counted, "2
 * open". Its glyph is the door's or the window's where what is open, or
 * while nothing is, every sensor there, is one; and what it counts is said
 * before it for a screen reader unless its words name it.
 */
export function placeContacts(language: Language, tiles: readonly Tile[]) {
  const words = contactWords[language];
  const sensors = tiles.filter((tile) => tile.kind === "contact");
  const contacts = contactsOf(tiles);
  if (!contacts) return null;
  const open = contacts.open > 0;
  const opened = oneType(
    sensors.filter((tile) => !tile.disabled && tile.contact?.open),
  );
  const all = oneType(sensors);
  const named = open && opened !== null && opened !== "contact";
  const type = (open ? opened : all) ?? "contact";
  return {
    open,
    isUnknown: !open && contacts.closed === 0,
    text: named
      ? contacts.open === 1
        ? words.types[opened].oneOpen
        : words.types[opened].severalOpen(contacts.open)
      : open
        ? words.countOpen(contacts.open)
        : closedText(
            language,
            contacts,
            contacts.closed === 1 ? words.closed : words.allClosed,
          ),
    ...(type !== "contact" && { shownAs: type }),
    label: named ? null : words.types[all ?? "contact"].title,
  };
}

/**
 * Contact sensors as a summary card says them: how many are open, "All
 * closed" once each has said so, how many are closed while others are not
 * known, or "No readings"; under it, how many are not known while any
 * other is known, since a count must not hide a sensor nobody can vouch
 * for; and whether any is open.
 */
export function contactsSummary(language: Language, contacts: Contacts) {
  const known = contacts.open + contacts.closed;
  return {
    open: contacts.open > 0,
    status: contactsStatus(language, contacts),
    note:
      contacts.unknown > 0 && known > 0
        ? contactWords[language].countNotKnown(contacts.unknown)
        : null,
  };
}
