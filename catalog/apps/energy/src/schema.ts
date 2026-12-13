import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { Entry, Setup } from "./model.js";

export const installation = sqliteTable("installation", {
  id: integer("id").primaryKey(),
  revision: integer("revision").notNull(),
  settings: text("settings", { mode: "json" }).$type<Setup>().notNull(),
});
export const ledger = sqliteTable("ledger", {
  id: integer("id").primaryKey(),
  tankId: integer("tank_id").notNull(),
  event: text("event", { mode: "json" }).$type<Entry>().notNull(),
});

// One observation per provider, entity and UTC hour, even after retries.
export const outdoor = sqliteTable("outdoor", {
  id: text("id").primaryKey(),
  source: text("source").notNull(),
  at: text("at").notNull(),
  tenths: integer("tenths").notNull(),
});
