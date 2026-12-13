import { z } from "zod";

import type { HistoryPeriod, HistoryStatistic } from "./history.js";

// The home's outside temperature: one reading the core keeps for the whole
// home, from the source the household chose in Settings → Household, so
// every app, automation and the Assistant read the same value. The source is
// Weather's forecast or a temperature sensor; the core never swaps one for
// the other or joins them. A reading more than a day old is out of date: it
// keeps its value and time, and says so.

/** Reading the home's outside temperature and following its changes. */
export const outsideReadPermission = "outside.read";
/** Reading what the outside temperature was, with `outside.read`. */
export const outsideHistoryPermission = "history.read:outside";

/** How long a reading stays fresh: older than this, it is out of date. */
export const outsideFreshMs = 24 * 60 * 60 * 1000;

/** Where the reading comes from: an app's forecast, or a sensor's part. */
export type OutsideSource =
  | { kind: "weather"; app: string; key: string }
  | { kind: "device"; device: string; capability: string };

export const outsideSourceSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("weather"),
    app: z.string().min(1),
    key: z.string().min(1),
  }),
  z.object({
    kind: z.literal("device"),
    device: z.string().min(1),
    capability: z.string().min(1),
  }),
]);

/** The home's outside temperature, as everyone reads it. */
export type OutsideTemperature = {
  /** A sensor's comes with its device's name, for saying where it's from. */
  source:
    | { kind: "weather"; app: string; key: string }
    | { kind: "device"; device: string; capability: string; name: string };
  /** In °C; null while the source has said nothing yet. */
  temperatureC: number | null;
  /** When the source observed it, never when the core looked. */
  observedAt: string | null;
  /** More than a day old: the value stays, and isn't to be acted on. */
  outOfDate: boolean;
  /** When it goes out of date if nothing newer comes. */
  outOfDateAt: string | null;
};

/** What reads the outside temperature's history asks: roll-ups over a range. */
export type OutsideHistoryQuery = {
  period: HistoryPeriod;
  from: string;
  to: string;
};

export const outsideHistoryQuerySchema = z.object({
  period: z.enum(["5m", "hour"]),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});

/**
 * One source's span of a range: while the household had it chosen. A
 * sensor's roll-ups are its own device history; Weather's are what the core
 * recorded while Weather was the source. `kept` is false where that history
 * isn't kept, and then it has no roll-ups.
 */
export type OutsideHistoryPart = {
  source: OutsideSource;
  from: string;
  to: string;
  kept: boolean;
  /** The temperature in °C over each period that has ended, oldest first. */
  statistics: HistoryStatistic[];
};

/**
 * The outside temperature over a range, one part per source in it, oldest
 * first and never joined into one line; none where the home had none.
 */
export type OutsideHistory = {
  period: HistoryPeriod;
  from: string;
  to: string;
  parts: OutsideHistoryPart[];
};

/** A forecast that can be the source, as Settings → Household lists it. */
export type OutsideWeatherChoice = {
  app: string;
  key: string;
  /** The app's name, which tells two forecasts apart. */
  name: string;
  temperatureC: number | null;
  observedAt: string | null;
};

/** The household's choice and the reading it gives, for clients. */
export type OutsideSettings = {
  /**
   * What the household chose: a source, `none`, or null while nobody has
   * chosen, when the home follows the first forecast there is.
   */
  chosen: OutsideSource | { kind: "none" } | null;
  /** The chosen sensor's name, once it was removed and left the home with none. */
  removed: string | null;
  /** Whether Weather's readings are kept for its history. */
  weatherHistoryKept: boolean;
  /** The reading now; null with none. */
  reading: OutsideTemperature | null;
  /**
   * The forecasts that can be chosen, by app id. Any temperature sensor can
   * be chosen too, which clients list from the devices they have.
   */
  weather: OutsideWeatherChoice[];
};

/** What Settings → Household saves. */
export const outsideChange = z
  .object({
    chosen: z
      .union([outsideSourceSchema, z.object({ kind: z.literal("none") })])
      .optional(),
    weatherHistoryKept: z.boolean().optional(),
  })
  .refine(
    (change) =>
      change.chosen !== undefined || change.weatherHistoryKept !== undefined,
    { message: "Say what to change: chosen or weatherHistoryKept" },
  );
export type OutsideChange = z.infer<typeof outsideChange>;

/** Whether two sources are the same one. */
export function sameOutsideSource(
  a: OutsideSource | null | undefined,
  b: OutsideSource | null | undefined,
): boolean {
  if (!a || !b) return !a && !b;
  return a.kind === "weather"
    ? b.kind === "weather" && a.app === b.app && a.key === b.key
    : b.kind === "device" &&
        a.device === b.device &&
        a.capability === b.capability;
}
