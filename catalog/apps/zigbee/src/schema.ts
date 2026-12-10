import { primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Zigbee's own database: how each device that stays on started after a
// power cut before the driver set it to start on (power-on.ts), by its key
// and the property that holds it, so it is put back as it was once the
// device no longer stays on.
export const powerOnBefore = sqliteTable(
  "power_on_before",
  {
    key: text("key").notNull(),
    property: text("property").notNull(),
    value: text("value").notNull(),
  },
  (table) => [primaryKey({ columns: [table.key, table.property] })],
);
