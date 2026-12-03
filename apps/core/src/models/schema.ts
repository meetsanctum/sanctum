import type { ModelCheck } from "@meetsanctum/app-sdk";
import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

// The home's AI models: the sources the household added, one of them in
// use, and the tokens each used by day.

/**
 * A source: Ollama on Sanctum, Ollama on a computer in the home, or a
 * provider and its key.
 */
export const modelSources = sqliteTable("model_sources", {
  id: text("id").primaryKey(),
  kind: text("kind", {
    enum: ["sanctum", "computer", "openrouter", "anthropic", "openai"],
  }).notNull(),
  model: text("model").notNull(),
  modelName: text("model_name").notNull(),
  // A computer's name and its address, pinned as an IP address and a port.
  computer: text("computer"),
  host: text("host"),
  port: integer("port"),
  // A provider's key, sealed with the core's key, and its last four
  // characters to show.
  sealedKey: text("sealed_key"),
  keyEnd: text("key_end"),
  // At most one source is in use.
  inUse: integer("in_use", { mode: "boolean" }).notNull(),
  // How the last check went.
  check: text("check", { mode: "json" }).$type<ModelCheck>(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/**
 * The tokens a source's model read and wrote on a day of the home's, for
 * what asked: an app by its id, or `check` for Settings' checks. A source
 * can change its model, so the model is kept with its tokens, by its id and
 * by its name as it was then. Tokens counted before models were kept have
 * an empty model.
 */
export const modelTokens = sqliteTable(
  "model_tokens",
  {
    day: text("day").notNull(),
    sourceId: text("source_id").notNull(),
    model: text("model").notNull().default(""),
    modelName: text("model_name").notNull().default(""),
    usedBy: text("used_by").notNull(),
    tokens: integer("tokens").notNull(),
    // Milliseconds since the epoch. Older rows have only the day.
    lastUsedAt: integer("last_used_at"),
  },
  (table) => [
    primaryKey({
      columns: [table.day, table.sourceId, table.model, table.usedBy],
    }),
  ],
);
