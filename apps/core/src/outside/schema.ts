import {
  index,
  integer,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

// The home's outside temperature: which source the household chose, which
// source the home had when, and Weather's readings while it was the source.
// A sensor's readings are its own device history.

export type OutsideSourceKind = "weather" | "device" | "none";

// One row: the household's choice. With none, or a null kind, nobody has
// chosen, and the home follows the first forecast there is.
export const outsideChoice = sqliteTable("outside_choice", {
  // Always 1.
  id: integer("id").primaryKey(),
  kind: text("kind").$type<OutsideSourceKind>(),
  app: text("app"),
  key: text("key"),
  deviceId: text("device_id"),
  capabilityId: text("capability_id"),
  // The chosen sensor's name once it was removed, which left the home with
  // none, until someone chooses again.
  removedName: text("removed_name"),
  // Whether Weather's readings are kept for its history.
  weatherHistoryKept: integer("weather_history_kept", { mode: "boolean" })
    .notNull()
    .default(true),
  // Cached forecasts before history was enabled cannot fill earlier gaps.
  weatherHistoryFrom: integer("weather_history_from", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// Which source the home had from `at` until the next row, kept two years
// so a history read can say which source each span came from.
export const outsideSources = sqliteTable(
  "outside_sources",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    at: integer("at", { mode: "timestamp_ms" }).notNull(),
    kind: text("kind").$type<OutsideSourceKind>().notNull(),
    app: text("app"),
    key: text("key"),
    deviceId: text("device_id"),
    capabilityId: text("capability_id"),
  },
  (table) => [index("outside_sources_at").on(table.at)],
);

// Weather's temperature each time its forecast was fetched, while Weather
// was the source and its history kept; kept as long as hourly roll-ups.
export const outsideWeather = sqliteTable(
  "outside_weather",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // When the forecast observed it.
    at: integer("at", { mode: "timestamp_ms" }).notNull(),
    app: text("app").notNull(),
    key: text("key").notNull(),
    temperatureC: real("temperature_c").notNull(),
  },
  (table) => [index("outside_weather_at").on(table.at)],
);
