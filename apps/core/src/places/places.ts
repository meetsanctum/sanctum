import {
  compare,
  currencies,
  homeLocationSchema,
  languageIds,
  roomArtworks,
  temperatureUnits,
  type Floor,
  type HomeLocation,
  type Places,
  type Language,
  type Room,
  type Zone,
} from "@meetsanctum/app-sdk";
import { homeClock, hourCycles } from "@meetsanctum/app-sdk/clock";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import type {
  ActivityAuthor,
  ChangedBy,
  RecordActivity,
} from "../activity/activity.js";
import type { CoreDatabase } from "../database.js";
import { suggestLocation } from "./location.js";
import { floors, home, rooms, zoneRooms, zones } from "./schema.js";

// The Places module: the home and its floors, rooms and zones, kept in the
// core because devices and apps such as Moods all place things in rooms, and
// where the home is, which Weather and natural light both need. Every
// client reads and changes them through its routes, shared ones too; apps
// read them with `places.read` and the location with `places.location`. The
// home's time zone stands on its own, so a household that keeps its
// coordinates to itself still has its clock, which the workflows engine
// reads.

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(60);
const level = z.number().int().min(-20).max(200);
const roomIds = z.array(id).max(500);

// The home's coordinates, with an optional elevation. An elevation left out
// stays while the latitude and longitude do (coordinatesAfter), so a client
// that does not know it yet takes nothing away; with new ones it goes, since
// it was for another place.
const coordinates = homeLocationSchema
  .pick({ latitude: true, longitude: true })
  .extend({ elevation: homeLocationSchema.shape.elevation.optional() });
const timeZone = homeLocationSchema.shape.timeZone;

// Null takes the time zone or the coordinates away, and the elevation with
// them.
export const homeChanges = z
  .object({
    name: name.optional(),
    timeZone: timeZone.nullable().optional(),
    coordinates: coordinates.nullable().optional(),
    temperatureUnit: z.enum(temperatureUnits).optional(),
    currency: z.enum(currencies).optional(),
    hourCycle: z.enum(hourCycles).optional(),
    language: z.enum(languageIds).optional(),
  })
  .refine(
    (changes) => Object.values(changes).some((value) => value !== undefined),
    "change the name, the time zone, the coordinates, the temperature unit, the hours or the language",
  );
// A new floor goes last unless it says where.
export const newFloor = z.object({ name, level: level.optional() });
export const floorChanges = z.object({
  id,
  name: name.optional(),
  level: level.optional(),
});
const artwork = z.enum(roomArtworks).optional();
function roomOf({
  artwork,
  ...room
}: Omit<Room, "artwork"> & { artwork: Room["artwork"] | null }): Room {
  return artwork ? { ...room, artwork } : room;
}

export const newRoom = z.object({
  name,
  artwork,
  floorId: id.nullable().default(null),
});
export const roomChanges = z.object({
  id,
  name: name.optional(),
  artwork,
  floorId: id.nullable().optional(),
});
export const newZone = z.object({ name, roomIds: roomIds.default([]) });
export const zoneChanges = z.object({
  id,
  name: name.optional(),
  roomIds: roomIds.optional(),
});
// Every floor, in the household's new order.
export const floorOrder = z.object({ ids: z.array(id) });
export const removal = z.object({ id });

// The home's name until the household gives it one.
const defaultHomeName = "Home";

// The home's id (schema.ts), made on the first start of its database. A
// row from before home ids gets one then, and a home without a row gets its
// row, with the default name until the household gives it one. A database
// restored from a backup made before home ids therefore gets a new id, and
// apps take it for another home.
export function loadHomeId(
  db: CoreDatabase,
  now: () => Date = () => new Date(),
) {
  const homeId = randomUUID();
  db.transaction(() => {
    db.update(home)
      .set({ homeId })
      .where(and(eq(home.id, 1), isNull(home.homeId)))
      .run();
    db.insert(home)
      .values({ id: 1, homeId, name: defaultHomeName, updatedAt: now() })
      .onConflictDoNothing()
      .run();
  });
  return db
    .select({ homeId: home.homeId })
    .from(home)
    .where(eq(home.id, 1))
    .get()!.homeId!;
}

export class PlacesError extends Error {
  constructor(
    // location_unavailable: the services that suggest a location did not
    // answer (location.ts). time_zone_needed: coordinates without a time
    // zone, which Weather and natural light could not use.
    // invalid_order: a floors' order that leaves one out or names one twice.
    readonly code:
      | "not_found"
      | "location_unavailable"
      | "time_zone_needed"
      | "invalid_order",
    message: string,
  ) {
    super(message);
  }
}

// The coordinates are both set or neither, and the elevation only with them.
function coordinatesOf(row: {
  latitude: number | null;
  longitude: number | null;
  elevation: number | null;
}) {
  return row.latitude !== null && row.longitude !== null
    ? {
        latitude: row.latitude,
        longitude: row.longitude,
        elevation: row.elevation,
      }
    : null;
}

// Where a change puts the home, keeping or dropping an elevation it leaves
// out as `coordinates` says.
function coordinatesAfter(
  changed: z.output<typeof coordinates> | null | undefined,
  current: ReturnType<typeof coordinatesOf>,
) {
  if (changed === undefined) return current;
  if (changed === null) return null;
  const isSameSpot =
    current?.latitude === changed.latitude &&
    current.longitude === changed.longitude;
  return {
    ...changed,
    elevation:
      changed.elevation === undefined
        ? isSameSpot
          ? current.elevation
          : null
        : changed.elevation,
  };
}

// A change of the places, once it has committed: every place before and
// after it.
export type PlacesChange = { before: Places; after: Places };

// Where the home is, before and after; null where it isn't set.
export type LocationChange = {
  before: HomeLocation | null;
  after: HomeLocation | null;
};

const compareNames = compare("en");
const byName = <T extends { name: string }>(a: T, b: T) =>
  compareNames(a.name, b.name);

/**
 * The rooms a room, a floor or a zone covers in these places, or undefined
 * for one the home doesn't have. A floor covers the rooms on it and may
 * cover none, as a zone may.
 */
export function roomsOfPlace(
  places: Places,
  place: { kind: "room" | "floor" | "zone"; id: string },
): string[] | undefined {
  switch (place.kind) {
    case "room":
      return places.rooms.some((room) => room.id === place.id)
        ? [place.id]
        : undefined;
    case "floor":
      return places.floors.some((floor) => floor.id === place.id)
        ? places.rooms
            .filter((room) => room.floorId === place.id)
            .map((room) => room.id)
        : undefined;
    case "zone":
      return places.zones.find((zone) => zone.id === place.id)?.roomIds;
  }
}

export function createPlaces(
  db: CoreDatabase,
  options: {
    record: RecordActivity;
    // Called after a change has committed, with every place before and
    // after it.
    onChange?: (change: PlacesChange) => void;
    // Where the home is changed, which apps read apart from the places.
    onLocationChange?: (change: LocationChange) => void;
    // Move dependent timers in the same transaction as the zone change.
    onTimeZoneChange?: (at: Date, previousZone: string) => void;
    // Capture dependent state before the foreign-key cascade; the returned
    // notification runs only once the removal has committed, before
    // onChange, so what follows the devices hears them move first.
    onRoomRemoving?: (roomId: string) => () => void;
    // For the location suggestion, which asks the internet.
    fetch?: typeof fetch;
    log?: (message: string) => void;
    now?: () => Date;
    // The time zone the core's own times use instead of the home's, as tests
    // set it.
    timeZone?: () => string | null;
  },
) {
  const { record } = options;
  const now = options.now ?? (() => new Date());

  // The home's name; the time zone its days run in: the one the household
  // set, or the host's while there is none, as the home clock counts it;
  // how it shows temperatures; the currency it counts money in; and how it writes times.
  function homeOf(row: typeof home.$inferSelect | undefined): Places["home"] {
    return {
      name: row?.name ?? defaultHomeName,
      timeZone: clockOf(row).timeZone,
      temperatureUnit: row?.temperatureUnit ?? "celsius",
      currency: row?.currency ?? "CHF",
      hourCycle: row?.hourCycle ?? "24h",
      language: row?.language ?? "en",
    };
  }

  // The home clock: the home's time zone, the host's while it has none,
  // its hours and the core's time.
  const clockOf = (row: typeof home.$inferSelect | undefined) =>
    homeClock({
      timeZone: options.timeZone?.() ?? row?.timeZone,
      hourCycle: row?.hourCycle ?? "24h",
      language: row?.language ?? "en",
      now,
    });

  // What reading the places and the home takes, each compiled once: apps
  // ask where the home is and what a room is called as they work, and so
  // does everything that names a place, far more often than a place
  // changes.
  const read = {
    home: db.select().from(home).prepare(),
    floors: db
      .select({ id: floors.id, name: floors.name, level: floors.level })
      .from(floors)
      .prepare(),
    rooms: db
      .select({
        id: rooms.id,
        name: rooms.name,
        floorId: rooms.floorId,
        artwork: rooms.artwork,
      })
      .from(rooms)
      .prepare(),
    zones: db.select({ id: zones.id, name: zones.name }).from(zones).prepare(),
    zoneRooms: db.select().from(zoneRooms).prepare(),
  };

  function list(): Places {
    const memberships = read.zoneRooms.all();
    return {
      home: homeOf(read.home.get()),
      floors: read.floors
        .all()
        .sort((a, b) => a.level - b.level || byName(a, b)),
      rooms: read.rooms.all().map(roomOf).sort(byName),
      zones: read.zones
        .all()
        .sort(byName)
        .map((zone) => ({
          ...zone,
          roomIds: memberships
            .filter((member) => member.zoneId === zone.id)
            .map((member) => member.roomId),
        })),
    };
  }

  // Runs a change and its activity entry in one transaction, then tells
  // live clients and running apps, after `committed` when given.
  function change<T>(
    by: ChangedBy,
    action: string,
    work: () => {
      subjectId?: string;
      result: T;
      detail?: Record<string, unknown>;
    },
    committed?: () => void,
  ): T {
    const before = list();
    const wasAt = locationNow();
    const result = db.transaction(() => {
      const done = work();
      record({
        action,
        outcome: "ok",
        personId: by.personId,
        clientId: by.clientId,
        subjectId: done.subjectId,
        detail: done.detail,
      });
      return done.result;
    });
    committed?.();
    options.onChange?.({ before, after: list() });
    const isAt = locationNow();
    if (JSON.stringify(wasAt) !== JSON.stringify(isAt)) {
      options.onLocationChange?.({ before: wasAt, after: isAt });
    }
    return result;
  }

  function notFound(kind: string, placeId: string) {
    return new PlacesError("not_found", `No ${kind} ${placeId}`);
  }

  function assertFloor(floorId: string | null | undefined) {
    if (
      floorId &&
      !db
        .select({ id: floors.id })
        .from(floors)
        .where(eq(floors.id, floorId))
        .get()
    ) {
      throw notFound("floor", floorId);
    }
  }

  function setZoneRooms(zoneId: string, ids: readonly string[]) {
    const unique = [...new Set(ids)];
    const known = unique.length
      ? db
          .select({ id: rooms.id })
          .from(rooms)
          .where(inArray(rooms.id, unique))
          .all()
      : [];
    const missing = unique.find(
      (each) => !known.some((room) => room.id === each),
    );
    if (missing) {
      throw notFound("room", missing);
    }
    db.delete(zoneRooms).where(eq(zoneRooms.zoneId, zoneId)).run();
    if (unique.length) {
      db.insert(zoneRooms)
        .values(unique.map((roomId) => ({ zoneId, roomId })))
        .run();
    }
    return unique;
  }

  // The home's name, time zone and coordinates with its elevation.
  // Where the home is, for apps: its coordinates, elevation and time zone, or null
  // until the household has set the coordinates and time zone.
  function locationNow(): HomeLocation | null {
    const { timeZone: zone, coordinates: at } = homeInfo();
    return zone && at ? { ...at, timeZone: zone } : null;
  }

  function homeInfo() {
    const row = read.home.get();
    return {
      name: row?.name ?? defaultHomeName,
      timeZone: row?.timeZone ?? null,
      coordinates: row ? coordinatesOf(row) : null,
      temperatureUnit: row?.temperatureUnit ?? "celsius",
      currency: row?.currency ?? "CHF",
      hourCycle: row?.hourCycle ?? "24h",
      language: row?.language ?? "en",
    };
  }

  function recordLanguage(by: ActivityAuthor, language: Language) {
    record({
      action: "home.language",
      outcome: "ok",
      ...by,
      detail: { language },
    });
  }

  function setLanguage(by: ActivityAuthor, language: Language) {
    if (homeInfo().language === language) return;
    const before = list();
    db.transaction(() => {
      const set = { language, updatedAt: now() };
      db.insert(home)
        .values({ id: 1, name: defaultHomeName, ...set })
        .onConflictDoUpdate({ target: home.id, set })
        .run();
      recordLanguage(by, language);
    });
    // Clients follow the home's language as they follow the rest of it.
    options.onChange?.({ before, after: list() });
  }

  return {
    list,
    home: homeInfo,

    /**
     * The home clock uses the saved hour preference and the home's zone,
     * falling back to the host's zone while the home has none.
     */
    clock: () => clockOf(read.home.get()),

    /** The home's one language for speech, English until it's set. */
    language: (): Language => read.home.get()?.language ?? "en",

    /**
     * Sets the home's language, which smart speakers speak and automatic
     * device names follow; Household sets it for someone in the home.
     */
    setLanguage,

    location: locationNow,

    // The home's time zone, or null while it uses the host's.
    timeZone(): string | null {
      return homeInfo().timeZone;
    },

    hasRoom(roomId: string) {
      return !!db
        .select({ id: rooms.id })
        .from(rooms)
        .where(eq(rooms.id, roomId))
        .get();
    },

    hasFloor(floorId: string) {
      return !!db
        .select({ id: floors.id })
        .from(floors)
        .where(eq(floors.id, floorId))
        .get();
    },

    hasZone(zoneId: string) {
      return !!db
        .select({ id: zones.id })
        .from(zones)
        .where(eq(zones.id, zoneId))
        .get();
    },

    // Where the home's public IP address says it is (location.ts), for
    // someone to check and save; nothing is saved here.
    async suggestLocation(by: ChangedBy) {
      const entry = {
        action: "home.suggestLocation",
        personId: by.personId,
        clientId: by.clientId,
      };
      try {
        const suggestion = await suggestLocation(options.fetch ?? fetch);
        record({ ...entry, outcome: "ok" });
        return suggestion;
      } catch (error) {
        options.log?.(
          `places: no location suggestion (${error instanceof Error ? error.message : String(error)})`,
        );
        record({ ...entry, outcome: "failed", reason: "location_unavailable" });
        throw new PlacesError(
          "location_unavailable",
          "The location services did not answer",
        );
      }
    },

    updateHome(by: ChangedBy, input: z.input<typeof homeChanges>) {
      const { language, ...changes } = homeChanges.parse(input);
      if (Object.values(changes).every((value) => value === undefined)) {
        if (language !== undefined) setLanguage(by, language);
        return homeInfo();
      }
      const newLanguage =
        language !== undefined && language !== homeInfo().language
          ? language
          : undefined;
      return change(by, "home.update", () => {
        const previousZone = clockOf(read.home.get()).timeZone;
        const current = homeInfo();
        const zone =
          changes.timeZone === undefined ? current.timeZone : changes.timeZone;
        const at = coordinatesAfter(changes.coordinates, current.coordinates);
        if (at && !zone) {
          throw new PlacesError(
            "time_zone_needed",
            "Coordinates need a time zone",
          );
        }
        const updatedAt = now();
        const set = {
          ...(changes.name === undefined ? {} : { name: changes.name }),
          ...(changes.temperatureUnit === undefined
            ? {}
            : { temperatureUnit: changes.temperatureUnit }),
          ...(changes.currency === undefined
            ? {}
            : { currency: changes.currency }),
          ...(changes.hourCycle === undefined
            ? {}
            : { hourCycle: changes.hourCycle }),
          ...(newLanguage === undefined ? {} : { language: newLanguage }),
          timeZone: zone,
          latitude: at?.latitude ?? null,
          longitude: at?.longitude ?? null,
          elevation: at?.elevation ?? null,
          updatedAt,
        };
        db.insert(home)
          .values({ id: 1, name: defaultHomeName, ...set })
          .onConflictDoUpdate({ target: home.id, set })
          .run();
        if (newLanguage !== undefined) recordLanguage(by, newLanguage);
        if (
          options.onTimeZoneChange &&
          clockOf(read.home.get()).timeZone !== previousZone
        ) {
          options.onTimeZoneChange(updatedAt, previousZone);
        }
        return { result: homeInfo() };
      });
    },

    addFloor(by: ChangedBy, input: z.input<typeof newFloor>): Floor {
      const values = newFloor.parse(input);
      return change(by, "floor.add", () => {
        const at = now();
        const last = Math.max(
          -1,
          ...read.floors.all().map((floor) => floor.level),
        );
        const floor = {
          id: randomUUID(),
          name: values.name,
          level: values.level ?? last + 1,
        };
        db.insert(floors)
          .values({ ...floor, createdAt: at, updatedAt: at })
          .run();
        return { subjectId: floor.id, result: floor };
      });
    },

    updateFloor(by: ChangedBy, input: z.input<typeof floorChanges>): Floor {
      const { id: floorId, ...changes } = floorChanges.parse(input);
      return change(by, "floor.update", () => {
        const updated = db
          .update(floors)
          .set({ ...changes, updatedAt: now() })
          .where(eq(floors.id, floorId))
          .returning({ id: floors.id, name: floors.name, level: floors.level })
          .get();
        if (!updated) {
          throw notFound("floor", floorId);
        }
        return { subjectId: floorId, result: updated };
      });
    },

    // Puts the floors in the household's order, numbering them from 0. It
    // names every floor once, so no floor is left without a place.
    orderFloors(by: ChangedBy, input: z.input<typeof floorOrder>): Floor[] {
      const { ids } = floorOrder.parse(input);
      return change(by, "floor.order", () => {
        const known = read.floors.all().map((floor) => floor.id);
        const missing = known.find((floorId) => !ids.includes(floorId));
        if (missing) {
          throw new PlacesError(
            "invalid_order",
            `The order leaves out floor ${missing}`,
          );
        }
        if (new Set(ids).size !== ids.length) {
          throw new PlacesError(
            "invalid_order",
            "The order names a floor twice",
          );
        }
        const unknown = ids.find((floorId) => !known.includes(floorId));
        if (unknown) {
          throw notFound("floor", unknown);
        }
        const at = now();
        ids.forEach((floorId, index) => {
          db.update(floors)
            .set({ level: index, updatedAt: at })
            .where(eq(floors.id, floorId))
            .run();
        });
        return { result: list().floors };
      });
    },

    // Its rooms stay, on no floor.
    removeFloor(by: ChangedBy, input: z.input<typeof removal>) {
      const { id: floorId } = removal.parse(input);
      change(by, "floor.remove", () => {
        if (
          !db.delete(floors).where(eq(floors.id, floorId)).returning().get()
        ) {
          throw notFound("floor", floorId);
        }
        return { subjectId: floorId, result: undefined };
      });
    },

    addRoom(by: ChangedBy, input: z.input<typeof newRoom>): Room {
      const values = newRoom.parse(input);
      return change(by, "room.add", () => {
        assertFloor(values.floorId);
        const at = now();
        const room = { id: randomUUID(), ...values };
        db.insert(rooms)
          .values({ ...room, createdAt: at, updatedAt: at })
          .run();
        return { subjectId: room.id, result: room };
      });
    },

    updateRoom(by: ChangedBy, input: z.input<typeof roomChanges>): Room {
      const { id: roomId, ...changes } = roomChanges.parse(input);
      return change(by, "room.update", () => {
        assertFloor(changes.floorId);
        const updated = db
          .update(rooms)
          .set({ ...changes, updatedAt: now() })
          .where(eq(rooms.id, roomId))
          .returning({
            id: rooms.id,
            name: rooms.name,
            floorId: rooms.floorId,
            artwork: rooms.artwork,
          })
          .get();
        if (!updated) {
          throw notFound("room", roomId);
        }
        return { subjectId: roomId, result: roomOf(updated) };
      });
    },

    // Its devices stay, in no room, and it leaves its zones.
    removeRoom(by: ChangedBy, input: z.input<typeof removal>) {
      const { id: roomId } = removal.parse(input);
      const notify = options.onRoomRemoving?.(roomId);
      change(
        by,
        "room.remove",
        () => {
          const removed = db
            .delete(rooms)
            .where(eq(rooms.id, roomId))
            .returning()
            .get();
          if (!removed) {
            throw notFound("room", roomId);
          }
          // Its name, for the entries that name the room.
          return {
            subjectId: roomId,
            result: undefined,
            detail: { name: removed.name },
          };
        },
        notify,
      );
    },

    addZone(by: ChangedBy, input: z.input<typeof newZone>): Zone {
      const values = newZone.parse(input);
      return change(by, "zone.add", () => {
        const at = now();
        const zoneId = randomUUID();
        db.insert(zones)
          .values({
            id: zoneId,
            name: values.name,
            createdAt: at,
            updatedAt: at,
          })
          .run();
        const members = setZoneRooms(zoneId, values.roomIds);
        return {
          subjectId: zoneId,
          result: { id: zoneId, name: values.name, roomIds: members },
        };
      });
    },

    updateZone(by: ChangedBy, input: z.input<typeof zoneChanges>): Zone {
      const {
        id: zoneId,
        roomIds: members,
        ...changes
      } = zoneChanges.parse(input);
      return change(by, "zone.update", () => {
        const updated = db
          .update(zones)
          .set({ ...changes, updatedAt: now() })
          .where(eq(zones.id, zoneId))
          .returning({ id: zones.id, name: zones.name })
          .get();
        if (!updated) {
          throw notFound("zone", zoneId);
        }
        const roomList = members
          ? setZoneRooms(zoneId, members)
          : db
              .select({ roomId: zoneRooms.roomId })
              .from(zoneRooms)
              .where(eq(zoneRooms.zoneId, zoneId))
              .all()
              .map((member) => member.roomId);
        return { subjectId: zoneId, result: { ...updated, roomIds: roomList } };
      });
    },

    removeZone(by: ChangedBy, input: z.input<typeof removal>) {
      const { id: zoneId } = removal.parse(input);
      change(by, "zone.remove", () => {
        if (!db.delete(zones).where(eq(zones.id, zoneId)).returning().get()) {
          throw notFound("zone", zoneId);
        }
        return { subjectId: zoneId, result: undefined };
      });
    },
  };
}

export type PlacesModule = ReturnType<typeof createPlaces>;
