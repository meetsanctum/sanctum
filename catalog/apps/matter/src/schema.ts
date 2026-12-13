import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// A sharing window has a temporary name. The core keeps the key it saw
// during discovery, while the controller assigns a permanent node id.
export const plugs = sqliteTable("plugs", {
  key: text("key").primaryKey(),
  fabric: text("fabric").notNull(),
  node: text("node").notNull(),
  endpoint: integer("endpoint").notNull(),
});

// At most one commission at a time. This survives the connection going
// away between commissioning and receiving the server's reply.
export const joining = sqliteTable("joining", {
  id: integer("id").primaryKey(),
  key: text("key").notNull(),
  fabric: text("fabric").notNull(),
  before: text("before", { mode: "json" }).$type<string[]>().notNull(),
  vendor: integer("vendor"),
  product: integer("product"),
  started: integer("started").notNull(),
});
