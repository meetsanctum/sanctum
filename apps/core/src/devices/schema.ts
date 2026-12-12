import type {
  Actor,
  Availability,
  CapabilityKind,
  CycleSettings,
  DeviceProblem,
  FirmwareInfo,
  Localized,
  SyncStatus,
  ThermostatMode,
} from "@meetsanctum/app-sdk";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { rooms } from "../places/schema.js";

// Devices: the registry of what driver apps bring in, and each device's
// typed capabilities with their state. What a device reported and what a
// command asked of it are kept apart.

export type StoredSetBy = {
  app: string | null;
  actor: Actor;
  asked: Record<string, unknown>;
  at: string;
};

/**
 * Where a machine that runs a programme is in its cycle, as the core tells
 * from what its plug draws (cycles.ts), with when it began drawing over its
 * running line or under its finished line, while it waits to be sure.
 */
export type StoredCycle = {
  state: "idle" | "running" | "finished";
  /** When it started running, or finished; none while idle. */
  since: string | null;
  above?: string;
  below?: string;
  /** Since when what it draws is unknown while it runs, as while offline. */
  unknown?: string;
  /**
   * What it draws while idle, learnt from what it held for minutes in the
   * last hour it was: its finished line sits a little above it.
   */
  standby?: number;
};

export const devices = sqliteTable(
  "devices",
  {
    id: text("id").primaryKey(),
    // The app that brings it, such as sanctum.zigbee, and that app's own key
    // for it, such as its Zigbee address.
    driver: text("driver").notNull(),
    key: text("key").notNull(),
    // What the driver calls it, and its own name: the one the household
    // gave it, or one the core made up from its room and type (naming.ts)
    // until then. Without either it goes by its driver's name.
    driverName: text("driver_name").notNull(),
    name: text("name"),
    autoNamed: integer("auto_named", { mode: "boolean" })
      .notNull()
      .default(false),
    manufacturer: text("manufacturer"),
    model: text("model"),
    // What its driver says it is, a device type's id as the driver said
    // it when it last registered the device (classification.ts).
    declaredType: text("declared_type"),
    // The type the household shows it as in place of its own, or nothing:
    // kept as chosen and used while the device's own type allows it.
    shownAs: text("shown_as"),
    // Whether its readings count for its room's and the home's summaries:
    // off for a sensor on a pipe, in a fridge or anywhere else that isn't
    // the room's air, which the household knows and its driver can't.
    inRoomSummaries: integer("in_room_summaries", { mode: "boolean" })
      .notNull()
      .default(true),
    // Removing a room keeps its devices, in no room.
    roomId: text("room_id").references(() => rooms.id, {
      onDelete: "set null",
    }),
    availability: text("availability").$type<Availability>().notNull(),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
    // What it runs and what an update is doing, where its driver can tell
    // (firmware.ts), and whether Check connection can ask it how it is.
    firmware: text("firmware", { mode: "json" }).$type<FirmwareInfo>(),
    // Where a washing machine, a dryer or a dishwasher is in its cycle
    // (cycles.ts), kept so a restart neither loses nor repeats it.
    cycle: text("cycle", { mode: "json" }).$type<StoredCycle>(),
    // The household's own Running and finished settings for it, each in
    // place of its type's: kept while it is shown as something else.
    cycleSettings: text("cycle_settings", { mode: "json" }).$type<
      Partial<CycleSettings>
    >(),
    probe: integer("probe", { mode: "boolean" }).notNull().default(false),
    // Whether it can show itself, as a light blinks (driver.identify).
    identify: integer("identify", { mode: "boolean" }).notNull().default(false),
    // Its battery's charge in percent, as its driver last reported it.
    battery: integer("battery"),
    // Whether the device itself says its battery is low, as its driver
    // last reported it; nothing while it has not said either way.
    batteryLow: integer("battery_low", { mode: "boolean" }),
    // When its driver said its network no longer has it, as after a reset,
    // until a list of the network has it again.
    leftAt: integer("left_at", { mode: "timestamp_ms" }),
    // What its driver says is wrong with it, in the words and with the
    // questions its manifest declares, in each language it has them in,
    // until it says nothing is.
    problem: text("problem", { mode: "json" }).$type<
      DeviceProblem<Localized>
    >(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("devices_driver_key").on(table.driver, table.key),
    index("devices_room_id").on(table.roomId),
  ],
);

export const deviceCapabilities = sqliteTable(
  "device_capabilities",
  {
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    // Unique within its device, such as "light", or "l1" and "l2".
    id: text("id").notNull(),
    kind: text("kind").$type<CapabilityKind>().notNull(),
    // Its order on the device, as the driver listed it.
    position: integer("position").notNull(),
    features: text("features", { mode: "json" })
      .$type<Record<string, unknown>>()
      .notNull(),
    // What the device last reported (a light that is off keeps the
    // brightness it comes back at, sync.ts), and the fields a command asked
    // for until the device confirms them.
    observed: text("observed", { mode: "json" }).$type<
      Record<string, unknown>
    >(),
    desired: text("desired", { mode: "json" }).$type<Record<string, unknown>>(),
    sync: text("sync").$type<SyncStatus>().notNull(),
    // While a command is pending, the power or mode of earlier commands
    // that the device has yet to report (sync.ts).
    awaiting: text("awaiting", { mode: "json" }).$type<
      (boolean | ThermostatMode)[]
    >(),
    // The last command the core carried out for it: the app that sent it,
    // if any, the actor behind it, the fields it asked for and when.
    setBy: text("set_by", { mode: "json" }).$type<StoredSetBy>(),
    // When the device last reported a change in a tracked field, such as
    // whether a sensor sees motion or a thermostat is heating.
    changedAt: integer("changed_at", { mode: "timestamp_ms" }),
    // When this sensor last reported, independent of the device's other probes.
    reportedAt: integer("reported_at", { mode: "timestamp_ms" }),
    // Whether its last report held a reading it can't have, which the core
    // left out of observed (readings.ts in the app SDK).
    readingError: integer("reading_error", { mode: "boolean" })
      .notNull()
      .default(false),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.deviceId, table.id] })],
);

// What each place senses, worked out from its sensors and kept, so that it
// changes only as the place itself does (motion.ts): one row for each room,
// zone and the home, and each kind of sensing, which is motion so far.
export const placeSensing = sqliteTable(
  "place_sensing",
  {
    // "home", "room:<id>", "floor:<id>" or "zone:<id>".
    place: text("place").notNull(),
    // The kind of part it senses with, such as motion.
    kind: text("kind").$type<CapabilityKind>().notNull(),
    // Whether any of its sensors answers, and whether one of those senses
    // something now.
    answering: integer("answering", { mode: "boolean" }).notNull(),
    active: integer("active", { mode: "boolean" }).notNull(),
    // Since when it has sensed nothing, while it answers and senses nothing;
    // null while it senses something, answers not, or nobody knows when.
    inactiveSince: integer("inactive_since", { mode: "timestamp_ms" }),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.place, table.kind] })],
);
