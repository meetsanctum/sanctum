import {
  deviceWords,
  languageIds,
  languages,
  sensor,
  type DeviceType,
  type Language,
  type SensorMeasure,
} from "@meetsanctum/app-sdk";
import { and, asc, eq } from "drizzle-orm";

import type { CoreDatabase } from "../database.js";
import type { PlacesModule } from "../places/places.js";
import { deviceType } from "./classification.js";
import { deviceCapabilities, devices } from "./schema.js";

// Automatic device names: a device the household has not named is called
// after its room and what it is, in the home's language, "Office Light", or
// "Light" while it is in no room, and numbered from 2 when another device
// has that name: "Office Light 2". Names are compared ignoring case and
// spacing. A device keeps a number that is still free, so removing "Office
// Light" does not rename "Office Light 2". The type's word follows the
// language: "Office Light 2" becomes "Office Licht 2". The room's name is
// never translated, and written by the language's rule for names. A device Sanctum
// cannot use is an "Unknown Device" in any room, since its type has no word
// to follow a room's name. A sensor is called by what it measures: "Office
// Temperature Sensor", and "Office Environment Sensor" for one that
// measures several things.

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

/**
 * What a device of this type is called in this room, before any number:
 * its title in no room, and in any room if the type has no noun.
 */
export function baseName(
  language: Language,
  type: DeviceType,
  room: string | null,
  measures?: readonly SensorMeasure[],
) {
  const { noun, title } = deviceWords(language, type, measures);
  // German's noun carries its gender and plural beside it.
  const singular =
    noun !== null && typeof noun === "object" ? noun.singular : noun;
  return writeName[language](room && singular ? `${room} ${singular}` : title);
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

function preferredName(
  base: string,
  current: string | null | undefined,
  others: readonly string[],
) {
  const number = current ? numberAfter([base, ...others], current) : null;
  return number === null ? null : `${base}${number}`;
}

function freeName(base: string, taken: ReadonlySet<string>) {
  let name = base;
  for (let number = 2; taken.has(normal(name)); number++) {
    name = `${base} ${number}`;
  }
  return name;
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
  const preferred = preferredName(base, current, others);
  return preferred !== null && !names.has(normal(preferred))
    ? preferred
    : freeName(base, names);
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

  function basesOf(
    device: typeof devices.$inferSelect,
    rooms: ReadonlyMap<string, string>,
    home: Language,
  ) {
    const type = deviceType(device);
    const measures = type === "sensor" ? measuresOf(device.id) : [];
    const room = (device.roomId && rooms.get(device.roomId)) || null;
    const nameIn = (each: Language) => baseName(each, type, room, measures);
    return {
      base: nameIn(home),
      others: languageIds.filter((each) => each !== home).map(nameIn),
    };
  }

  function saveName(id: string, name: string) {
    db.update(devices).set({ name }).where(eq(devices.id, id)).run();
  }

  // Names an auto-named device after its room and type, unless another
  // device has that name already. Devices without a name of their own go
  // by their driver's.
  function rename(id: string) {
    const device = db.select().from(devices).where(eq(devices.id, id)).get();
    if (!device?.autoNamed) return;
    const { base, others } = basesOf(device, roomNames(), language());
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
    if (name !== device.name) saveName(id, name);
  }

  // Reserve names the household chose and the numbers devices can keep
  // before handing out free numbers, oldest device first in each pass.
  function namesForAll() {
    const rows = db
      .select()
      .from(devices)
      .orderBy(asc(devices.createdAt))
      .all();
    const rooms = roomNames();
    const home = language();
    const taken = new Set(
      rows
        .filter(({ autoNamed }) => !autoNamed)
        .map(({ name, driverName }) => normal(name ?? driverName)),
    );
    const plans = [];
    for (const device of rows) {
      if (!device.autoNamed) continue;
      const { base, others } = basesOf(device, rooms, home);
      const preferred = preferredName(base, device.name, others);
      const name =
        preferred !== null && !taken.has(normal(preferred)) ? preferred : null;
      if (name !== null) taken.add(normal(name));
      plans.push({ device, base, name });
    }
    return plans.flatMap(({ device, base, name }) => {
      const next = name ?? freeName(base, taken);
      taken.add(normal(next));
      return next === device.name ? [] : [{ id: device.id, name: next }];
    });
  }

  return { rename, namesForAll, saveName };
}
