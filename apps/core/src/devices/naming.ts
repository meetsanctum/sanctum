import {
  deviceWords,
  languageIds,
  languages,
  sensor,
  type DeviceWords,
  type Language,
  type SensorMeasure,
} from "@meetsanctum/app-sdk";
import { and, eq } from "drizzle-orm";

import type { CoreDatabase } from "../database.js";
import type { PlacesModule } from "../places/places.js";
import { deviceType } from "./classification.js";
import { deviceCapabilities, devices } from "./schema.js";

// Automatic device names: a device the household has not named is called
// after its room and what it is, in the home's language, "Office Light", or
// "Light" while it is in no room, and numbered from 2 when another device
// has that name: "Office Light 2". Names are compared ignoring case and
// spacing. A device keeps a number that is still free, so removing "Office
// Light" does not rename "Office Light 2", and a new language changes only
// the type's word: "Office Light 2" becomes "Office Licht 2", and the
// room's name stays as the household typed it. A device Sanctum cannot use
// is an "Unknown Device" in any room, since its type has no word to follow a
// room's name. A sensor is called by what it measures: "Office Temperature
// Sensor", and "Office Environment Sensor" for one that measures several
// things.

const englishWords = new Intl.Segmenter(languages.en.locale, {
  granularity: "word",
});

// "living room light" as "Living Room Light". A word with a capital of its
// own, "TV" or "iPad", stays as it is. Word boundaries keep punctuation
// outside a word and apostrophes within it.
function capitalizeWords(name: string) {
  return Array.from(englishWords.segment(name), ({ segment, isWordLike }) =>
    isWordLike && !/\p{Lu}/u.test(segment)
      ? segment.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase())
      : segment,
  ).join("");
}

// How each language writes a name: English starts each word with a capital,
// as a name's words do. German writes only its nouns with one, which a
// type's word already is, so a name only starts with a capital and the
// room's other words stay as typed: "Über den Wolken Licht".
const writeName: Record<Language, (name: string) => string> = {
  en: capitalizeWords,
  de: (name) => name.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()),
};

// The word that follows a room's name: German's noun carries its gender and
// plural beside it.
function nounOf(words: DeviceWords<Language>) {
  const { noun } = words;
  return noun === null || typeof noun === "string" ? noun : noun.singular;
}

/**
 * What a device with these words is called in this room, before any number:
 * its title in no room, and in any room for words with no noun.
 */
export function baseName<L extends Language>(
  language: L,
  words: DeviceWords<L>,
  room: string | null,
) {
  const noun = nounOf(words);
  return writeName[language](room && noun ? `${room} ${noun}` : words.title);
}

const normal = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

// What follows the first of these bases a name starts with: "" for the base
// itself, " 2" and on for a number from 2, or null for none.
function numberAfter(bases: readonly string[], name: string) {
  for (const base of bases) {
    const rest = normal(name).slice(normal(base).length);
    if (
      normal(name).startsWith(normal(base)) &&
      (rest === "" || /^ ([2-9]|[1-9]\d+)$/.test(rest))
    ) {
      return rest;
    }
  }
  return null;
}

/**
 * The name for a device called after `base`, which no other device has
 * (`taken`): its current name's number while it is free, whether the name
 * is after `base` or after the same device's base in another language
 * (`others`), otherwise the base, or the base with the lowest free number.
 */
export function automaticName(
  base: string,
  taken: Iterable<string>,
  current?: string | null,
  others: readonly string[] = [],
) {
  const names = new Set([...taken].map(normal));
  const free = (name: string) => !names.has(normal(name));
  const number = current ? numberAfter([base, ...others], current) : null;
  // Keep the number, in the base's spelling and language.
  if (number !== null && free(`${base}${number}`)) {
    return `${base}${number}`;
  }
  let name = base;
  for (let number = 2; !free(name); number++) {
    name = `${base} ${number}`;
  }
  return name;
}

/** Names the core's auto-named devices, inside the change that needs it. */
export function createNaming(
  db: CoreDatabase,
  places: Pick<PlacesModule, "list">,
  // The language names are in: the home's while screens follow it.
  language: () => Language,
) {
  function roomNames() {
    return new Map(places.list().rooms.map((room) => [room.id, room.name]));
  }

  // What a device's sensors measure, as stored. Features stored by another
  // build that don't parse say nothing.
  function measuresOf(id: string): SensorMeasure[] {
    return db
      .select({ features: deviceCapabilities.features })
      .from(deviceCapabilities)
      .where(
        and(
          eq(deviceCapabilities.deviceId, id),
          eq(deviceCapabilities.kind, "sensor"),
        ),
      )
      .all()
      .flatMap(({ features }) => {
        const parsed = sensor.features.safeParse(features);
        return parsed.success ? [parsed.data.measures] : [];
      });
  }

  // Names an auto-named device after its room and type, unless another
  // device has that name already. Devices without a name of their own go
  // by their driver's.
  function rename(id: string, rooms = roomNames()) {
    const device = db.select().from(devices).where(eq(devices.id, id)).get();
    if (!device?.autoNamed) {
      return;
    }
    const type = deviceType(device);
    const measures = type === "sensor" ? measuresOf(id) : [];
    const room = (device.roomId && rooms.get(device.roomId)) || null;
    const nameIn = (each: Language) =>
      baseName(each, deviceWords(each, type, measures), room);
    const home = language();
    const base = nameIn(home);
    // What it would be called in the others, which a language change
    // leaves its name in.
    const others = languageIds.filter((each) => each !== home).map(nameIn);
    const taken = db
      .select({
        id: devices.id,
        name: devices.name,
        driverName: devices.driverName,
      })
      .from(devices)
      .all()
      .flatMap((other) =>
        other.id === id ? [] : [other.name ?? other.driverName],
      );
    const name = automaticName(base, taken, device.name, others);
    if (name !== device.name) {
      db.update(devices).set({ name }).where(eq(devices.id, id)).run();
    }
  }

  return { roomNames, rename };
}
