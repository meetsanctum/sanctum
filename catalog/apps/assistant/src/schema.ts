import type { ModelPlace, RequestReply } from "@meetsanctum/app-sdk";
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { KeptTool } from "./exchanges.js";

// The Assistant's own database: the household's conversations, its
// threads, each by the id the core gave it, and their exchanges, what was
// asked and answered with the tools it called. Each exchange keeps whether
// its model was in the home or online, so a model online never gets one
// answered in the home. The model's thoughts are never kept.

export const threads = sqliteTable(
  "threads",
  {
    id: text("id").primaryKey(),
    // What was first asked in it, which names it in a list.
    title: text("title").notNull(),
    // Where it began: on a smart speaker or a screen.
    from: text("from", { enum: ["speaker", "client"] }).notNull(),
    // Times in milliseconds since the epoch.
    startedAt: integer("started_at").notNull(),
    lastAt: integer("last_at").notNull(),
    // When it moved to Archived, or null while it isn't there.
    archivedAt: integer("archived_at"),
    // The model source its last request asked in place of the one in use,
    // by the core's id for it, or null when it asked the one in use.
    source: text("source"),
  },
  (table) => [index("threads_last_at").on(table.lastAt)],
);

export const exchanges = sqliteTable(
  "exchanges",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    // Only exchanges with the request's current key may reach a model.
    historyKey: text("history_key"),
    asked: text("asked").notNull(),
    at: integer("at").notNull(),
    how: text("how", { enum: ["spoken", "typed"] }).notNull(),
    // The speaker's or screen's name.
    fromName: text("from_name").notNull(),
    // Where the home's model was as it was asked: one online answers only
    // with what was answered online.
    answeredIn: text("answered_in").$type<ModelPlace>().notNull(),
    // The model asked, by its name, or null when its own commands answered.
    model: text("model"),
    tools: text("tools", { mode: "json" })
      .$type<KeptTool[]>()
      .notNull()
      .default(sql`'[]'`),
    reply: text("reply", { mode: "json" }).$type<RequestReply>(),
    repliedAt: integer("replied_at"),
    // Whether it ended before it was done, as a newer request took over.
    cutOff: integer("cut_off", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [index("exchanges_thread").on(table.threadId, table.id)],
);
