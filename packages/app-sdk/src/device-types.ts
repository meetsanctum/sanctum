import type { CycleRule } from "./cycles.js";
import type { DeviceCategory } from "./device-categories.js";
import { de } from "./device-words.de.js";
import { en } from "./device-words.en.js";
import {
  partKinds,
  type CapabilityKind,
  type SensorMeasure,
} from "./devices.js";
import type { Language } from "./languages.js";

// What a device is, to the household: what it is called, "Motion sensor" or
// "Office motion sensor", in each language's words (device-words.<id>.ts),
// and its icon in Settings. A capability kind says what one part of a
// device does; its type says what the whole device is, whatever driver
// brings it. Its driver says the type, from what its protocol tells of the
// device, and the core takes it where the device has what the type needs.
// For a driver whose protocol tells no more than the kinds, deviceTypeOf
// gives the first type in this order whose kinds a device has, so a light
// that also measures is a light, and a motion sensor that measures is a
// motion sensor.
//
// The household may show a device as another type where its own type
// lists it (`showAs`): a contact sensor as a door or a window, which no
// sensor can tell of itself, or a plug or a switch as the light or the
// appliance it powers; the core serves one shown as a light as an on/off
// light. Nothing asks for it, and
// a device is complete as its own type. A driver that knows more than the
// type says may give a new device's first choice, which is the
// household's from then on.

type DeviceTypeDefinition = {
  id: string;
  /** The capability kinds a device of this type has, each of them. */
  needs: readonly CapabilityKind[];
  /**
   * No capability tells it from the next type with its kinds, so
   * deviceTypeOf never gives it: a driver says a device is a plug from what
   * its protocol tells.
   */
  declaredOnly?: true;
  /** The types the household may show a device of this type as instead. */
  showAs?: readonly string[];
  /**
   * A device is one only where it is shown as one: no driver may say it is
   * one, though a driver may say a new device starts shown as one.
   */
  chosenOnly?: true;
  /**
   * Its tile opens its page rather than switching it, since a tap that
   * turns it off is the mistake to keep from it: a washing machine cut off
   * mid-cycle.
   */
  opensPage?: true;
  /**
   * It is meant to be on all the time, a fridge or a router: its tile and
   * page say it is on, and never turn White, since being on says nothing.
   */
  alwaysOn?: true;
  /**
   * The household says what it is, for what no other type names: the
   * answer names the device ("Living Room Aquarium").
   */
  named?: true;
  /**
   * It runs a programme, which the core tells from what its plug draws
   * (cycles.ts): when it runs, and when it has finished.
   */
  cycle?: CycleRule;
};

const minute = 60_000;

// What a plug or a switch may power and be shown as, besides a light: each
// an ordinary type, which a driver may say of a device that is one, as a
// smart fan is a fan. A device of any of them looks and acts the same
// whether a driver says it or the household shows a plug as it.
const appliances = [
  "air-purifier",
  "coffee-machine",
  "dehumidifier",
  "dishwasher",
  "dryer",
  "fan",
  "heater",
  "washing-machine",
  "other-appliance",
  "freezer",
  "fridge",
  "router",
  "other-stays-on",
] as const;

const types = [
  { id: "light", needs: ["light"] },
  // A thermostat whose relay or sensors also show stays a thermostat.
  { id: "thermostat", needs: ["thermostat"] },
  // A speaker that listens for its wake word: its microphones tell it from
  // any other media player, whether or not it plays.
  {
    id: "smart-speaker",
    needs: ["audio"],
  },
  // A TV box or speaker defaults to a media player even if it has a button
  // or a settings switch.
  {
    id: "media-player",
    needs: ["media"],
    showAs: ["tv", "speaker"],
  },
  // What a media player is, where the household says so: the TV a box
  // plays on, or a speaker that only plays.
  { id: "tv", needs: ["media"], chosenOnly: true },
  {
    id: "speaker",
    needs: ["media"],
    chosenOnly: true,
  },
  // A plug or a switch that powers a lamp or an appliance, where the
  // household shows it as what it powers: the core serves one shown as a
  // light as on/off lights.
  {
    id: "plug",
    needs: ["switch"],
    declaredOnly: true,
    showAs: ["light", ...appliances],
  },
  { id: "switch", needs: ["switch"], showAs: ["light", ...appliances] },
  // Appliances, each switched by its switch, the one part a plug brings.
  // deviceTypeOf gives a switch before any of them, so only a driver or the
  // household says one. A machine whose driver reports its programme but
  // can't switch it, as many washing machines and dishwashers can't be
  // from outside, fits none of these: its type would need that report in
  // place of a switch.
  { id: "air-purifier", needs: ["switch"] },
  { id: "coffee-machine", needs: ["switch"] },
  { id: "dehumidifier", needs: ["switch"] },
  { id: "fan", needs: ["switch"] },
  { id: "heater", needs: ["switch"] },
  // What runs a programme, which a tap must not cut short. Each finishes
  // once it is quiet for longer than its programmes pause: a washing
  // machine soaks for a few minutes, a dryer's tumbles after the end last
  // seconds, and a dishwasher dries quietly for 15 to 30 minutes. A dryer
  // heats from the start, so it runs only over more.
  {
    id: "dishwasher",
    needs: ["switch"],
    opensPage: true,
    cycle: {
      startWatts: 10,
      startForMs: minute,
      finishWatts: 5,
      finishForMs: 20 * minute,
    },
  },
  {
    id: "dryer",
    needs: ["switch"],
    opensPage: true,
    cycle: {
      startWatts: 50,
      startForMs: minute,
      finishWatts: 5,
      finishForMs: 3 * minute,
    },
  },
  {
    id: "washing-machine",
    needs: ["switch"],
    opensPage: true,
    cycle: {
      startWatts: 10,
      startForMs: minute,
      finishWatts: 5,
      finishForMs: 5 * minute,
    },
  },
  // What should never be off by accident.
  { id: "freezer", needs: ["switch"], opensPage: true, alwaysOn: true },
  { id: "fridge", needs: ["switch"], opensPage: true, alwaysOn: true },
  { id: "router", needs: ["switch"], opensPage: true, alwaysOn: true },
  // What a plug powers that none of the above names, switched or staying
  // on. Only the household says it: a driver knows what its device is,
  // and says that.
  {
    id: "other-appliance",
    needs: ["switch"],
    chosenOnly: true,
    named: true,
  },
  {
    id: "other-stays-on",
    needs: ["switch"],
    chosenOnly: true,
    named: true,
    opensPage: true,
    alwaysOn: true,
  },
  { id: "button", needs: ["button"] },
  // A motion sensor, which may measure too.
  {
    id: "motion",
    needs: ["motion"],
  },
  // A sensor that says whether what it sits on is open, which may measure
  // too.
  {
    id: "contact",
    needs: ["contact"],
    showAs: ["door", "window"],
  },
  // What a contact sensor sits on, where the household says so.
  {
    id: "door",
    needs: ["contact"],
    chosenOnly: true,
  },
  {
    id: "window",
    needs: ["contact"],
    chosenOnly: true,
  },
  { id: "sensor", needs: ["sensor"] },
  // What none of the above fits: a device with no capability Sanctum has,
  // which it cannot use. A room's name before it would promise more than
  // is known of it, so it is an unknown device wherever it is.
  { id: "unknown", needs: [] },
] as const satisfies readonly DeviceTypeDefinition[];

/** What a device is: one of the types' ids. */
export type DeviceType = (typeof types)[number]["id"];

/** Every type of device, in the order a device is matched against them. */
export const deviceTypes: readonly (DeviceTypeDefinition & {
  id: DeviceType;
})[] = types;

/** A type a driver may say: any but those only the household chooses. */
export type DeclaredType = Exclude<
  DeviceType,
  Extract<(typeof types)[number], { chosenOnly: true }>["id"]
>;

/** Every type a driver may say, in the order of the list. */
export const declaredTypes = deviceTypes
  .filter((each) => !each.chosenOnly)
  .map((each) => each.id) as [DeclaredType, ...DeclaredType[]];

/**
 * How a device of this type acts, whatever brings it: whether its tile
 * opens its page rather than switching it, whether it is always on, whether
 * the household names what it is, and when it runs a programme. A type
 * this version doesn't know acts as none of them.
 */
export function deviceTypeTraits(type: string): {
  opensPage: boolean;
  alwaysOn: boolean;
  named: boolean;
  cycle: CycleRule | null;
} {
  const found: DeviceTypeDefinition | undefined = deviceTypes.find(
    (each) => each.id === type,
  );
  return {
    opensPage: found?.opensPage === true,
    alwaysOn: found?.alwaysOn === true,
    named: found?.named === true,
    cycle: found?.cycle ?? null,
  };
}

/**
 * What a device with these capability kinds is, for a driver whose
 * protocol tells no more: the first type whose kinds it has. A plug is
 * never given, since no capability tells it from a switch; its driver says
 * it.
 */
export function deviceTypeOf(kinds: Iterable<CapabilityKind>): DeclaredType {
  const has = new Set(kinds);
  const type = deviceTypes.find(
    (each) =>
      !each.chosenOnly &&
      !each.declaredOnly &&
      each.needs.every((kind) => has.has(kind)),
  );
  // The last type needs nothing, so one always fits.
  return (type?.id ?? "unknown") as DeclaredType;
}

/**
 * Whether a device with these capability kinds may be of this type, as its
 * driver says: it has every kind the type needs. An unknown device is one
 * with no capability Sanctum uses on its own, so only a device with none,
 * or with only parts such as what it draws (partKinds), is unknown.
 */
export function fitsType(
  type: DeviceType,
  kinds: ReadonlySet<CapabilityKind>,
): boolean {
  if (type === "unknown") {
    return [...kinds].every((kind) => partKinds.includes(kind));
  }
  const { needs } = deviceTypes.find((each) => each.id === type)!;
  return needs.every((kind) => kinds.has(kind));
}

/** What a device is called in English: in no room, and after a room's name. */
export type EnglishDeviceWords = {
  readonly title: string;
  readonly noun: string | null;
};

/**
 * A German noun as sentences need it: the article and the words around it
 * follow its gender, and a count above one takes its plural.
 */
export type GermanNoun = {
  readonly singular: string;
  readonly gender: "masculine" | "feminine" | "neuter";
  readonly plural: string;
};

/** What a device is called in German: in no room, and after a room's name. */
export type GermanDeviceWords = {
  readonly title: string;
  readonly noun: GermanNoun | null;
};

type DeviceWordsIn = { en: EnglishDeviceWords; de: GermanDeviceWords };

/**
 * What a device is called in a language: its title while it is in no room,
 * "Motion sensor", and the noun its name calls it after its room's name,
 * "Office motion sensor". A device with no noun goes by its title in any
 * room. Each language's noun has the shape its sentences need.
 */
export type DeviceWords<L extends Language> = DeviceWordsIn[L];

/** What one language calls each type of device and each category. */
export type DeviceWordsTable<L extends Language> = {
  readonly types: Readonly<Record<DeviceType, DeviceWords<L>>>;
  /** A sensor that measures one thing, by what it measures. */
  readonly sensors: Readonly<Record<SensorMeasure, DeviceWords<L>>>;
  /** A sensor that measures several things. */
  readonly environmentSensor: DeviceWords<L>;
  /** Each category's name in the sidebar and above its section: "Lights". */
  readonly categories: Readonly<Record<DeviceCategory, string>>;
};

const tables: { readonly [L in Language]: DeviceWordsTable<L> } = { en, de };

/**
 * What a device of this type is called in a language: its type's words,
 * and for a sensor those of what it measures, one measure by its own words
 * and several as an environment sensor. A sensor that says no measure is a
 * sensor.
 */
export function deviceWords<L extends Language>(
  language: L,
  type: DeviceType,
  measures: readonly SensorMeasure[] = [],
): DeviceWords<L> {
  const table: DeviceWordsTable<L> = tables[language];
  let words = table.types[type];
  if (type === "sensor") {
    const [first, second] = new Set(measures);
    if (second !== undefined) words = table.environmentSensor;
    else if (first !== undefined) words = table.sensors[first];
  }
  const { noun } = words;
  return {
    ...words,
    noun: noun !== null && typeof noun === "object" ? { ...noun } : noun,
  };
}

/** A category's name in a language: "Lights". */
export function deviceCategoryTitle(
  language: Language,
  category: DeviceCategory,
): string {
  return tables[language].categories[category];
}

/** The types the household may show a device of this type as, besides its own. */
export function shownAsOf(type: DeviceType): DeviceType[] {
  const listed = deviceTypes.find((each) => each.id === type)?.showAs ?? [];
  return deviceTypes
    .filter((each) => listed.includes(each.id))
    .map((each) => each.id);
}

/**
 * What a device of this type is shown as: the household's choice while its
 * own type lists it, and its own type otherwise, as for a choice that no
 * longer fits or that this version does not know.
 */
export function shownType(
  own: DeviceType,
  chosen: string | null | undefined,
): DeviceType {
  return shownAsOf(own).find((each) => each === chosen) ?? own;
}

/**
 * What a device is of itself, from what it is shown as: its type where the
 * household chose none (`shownAs` null), and otherwise the first type that
 * offers the chosen one. A light is offered by a plug and a switch alike,
 * so a device's own type is DeviceInfo.ownType; this is for a core before
 * it, which shows nothing as a light.
 */
export function ownTypeOf(
  type: DeviceType,
  shownAs: DeviceType | null,
): DeviceType {
  if (shownAs === null) return type;
  return deviceTypes.find((each) => each.showAs?.includes(shownAs))?.id ?? type;
}

/**
 * What the household may show a device as, its own type first; nothing for
 * a device whose own type lists no other. A core before DeviceInfo.ownType
 * sends none, and its own type is then found from what it is shown as.
 */
export function showAsChoices(device: {
  type: DeviceType;
  shownAs: DeviceType | null;
  ownType?: DeviceType;
}): DeviceType[] {
  const own = device.ownType ?? ownTypeOf(device.type, device.shownAs);
  const others = shownAsOf(own);
  return others.length > 0 ? [own, ...others] : [];
}
