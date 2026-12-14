import { z } from "zod";

import { isTimeZone, type HourCycle } from "./clock.js";
import type { Language } from "./languages.js";

// Places: the home and its floors, rooms and zones, which the core keeps for
// every app. Apps refer to them by id and read them with ctx.places.list()
// under `places.read`. Where the home is says more about a household than
// its rooms do, so it has a permission of its own, `places.location`.

export const placesReadPermission = "places.read";
export const placesLocationPermission = "places.location";

/**
 * A floor of the home, such as Ground floor or Outside. A room is on one
 * floor or none, and a floor is a place of its own: its lights, motion and
 * light level are its rooms' together.
 */
export type Floor = {
  id: string;
  name: string;
  /**
   * Its place in the household's order of floors, lowest first, which
   * every list of floors follows.
   */
  level: number;
};

export const roomArtworks = [
  "neutral",
  "livingRoom",
  "kitchen",
  "bedroom",
  "diningRoom",
  "bathroom",
  "powderRoom",
  "office",
  "hallway",
  "nursery",
  "kidsRoom",
  "pantry",
  "storage",
  "library",
  "playroom",
  "laundry",
  "garage",
  "gym",
  "terrace",
  "garden",
] as const;
export type RoomArtwork = (typeof roomArtworks)[number];

export type Room = {
  /** The illustration on lighting tiles. Independent of the dashboard background. */
  artwork?: RoomArtwork;
  id: string;
  name: string;
  floorId: string | null;
};

/** A group of rooms the household names, such as "Upstairs" or "Kids". */
export type Zone = {
  id: string;
  name: string;
  roomIds: string[];
};

/**
 * How the home shows temperatures, which the household sets in Settings →
 * Household: the shell and apps' pages convert as they draw, while readings
 * and forecasts stay in Celsius.
 */
export const temperatureUnits = ["celsius", "fahrenheit"] as const;
export type TemperatureUnit = (typeof temperatureUnits)[number];

/**
 * The currency the home counts money in, such as what energy costs, which
 * the household sets in Settings → Household: Swiss francs until someone
 * changes it.
 */
export const currencies = ["CHF", "EUR", "GBP", "USD"] as const;
export type Currency = (typeof currencies)[number];

export type Places = {
  /**
   * The home's name; the time zone its days run in: the one someone set,
   * or the host's while there is none, as the core's own times use; the
   * unit it shows temperatures in, Celsius until someone changes it; and
   * the currency it counts money in, Swiss francs until someone changes it;
   * whether it writes times in 24 hours or 12, 24 until someone changes it;
   * and its language, English until someone changes it. It stands apart
   * from where the home is, which needs `places.location`.
   */
  home: {
    name: string;
    timeZone: string;
    temperatureUnit: TemperatureUnit;
    currency: Currency;
    hourCycle: HourCycle;
    /** Older cores may omit this. Use English when absent. */
    language?: Language;
  };
  floors: Floor[];
  rooms: Room[];
  zones: Zone[];
};

/**
 * What removing a room takes with it, for the warning read first
 * (`GET /api/places/rooms/removal?id=`): its devices, which move to No room
 * and stay paired; what apps keep for it, counted by app and type from their
 * entities in the room, which they clean up on place.removed; and the
 * workflows whose config names it.
 */
export type RoomRemoval = {
  devices: { id: string; name: string }[];
  entities: { app: string; type: string; title: string; count: number }[];
  workflows: { id: string; name: string }[];
};

/**
 * What removing a floor takes with it, for the warning read first
 * (`GET /api/places/floors/removal?id=`): its rooms, which stay, on no
 * floor; and the workflows whose config names it, which a remote's presses
 * kept by an app are among.
 */
export type FloorRemoval = {
  rooms: { id: string; name: string }[];
  workflows: { id: string; name: string }[];
};

/** Where the home is, which the household sets; the home's days run in its time zone. */
export const homeLocationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  /**
   * Metres above sea level, from the Dead Sea's shore to the highest peaks,
   * or null while the household has not said. Sun times count it, as
   * published tables do: the higher the home, the earlier the sun rises and
   * the later it sets.
   */
  elevation: z.number().min(-500).max(9000).nullable(),
  timeZone: z
    .string()
    .min(1)
    .max(64)
    .refine(isTimeZone, "use an IANA time zone such as Europe/Zurich"),
});
export type HomeLocation = z.infer<typeof homeLocationSchema>;
