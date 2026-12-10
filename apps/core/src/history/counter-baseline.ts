import { sql, type SQL } from "drizzle-orm";

import type { CoreDatabase } from "../database.js";
import { historyStates } from "./schema.js";
import { countOn } from "./statistics.js";

/**
 * The readings that reconstruct each counter at `before`: its accepted
 * level, and, while recovering from a reset, the peak and the last reset.
 * The reset keeps a level above half the peak from looking like noise.
 * Retaining these readings through cleanup also keeps recovery across a
 * long silence, without retaining every intervening reading.
 */
export function countedFrom(db: CoreDatabase, series: SQL, before: number) {
  const readings = db.all<{
    id: number;
    series: number;
    at: number;
    energy: number;
  }>(sql`
    select id, series_id as series, at, json_extract(state, '$.energy') as energy
    from ${historyStates}
    where series_id in (${series}) and at < ${before}
      and availability != 'offline'
      and json_type(state, '$.energy') in ('integer', 'real')
    order by series_id, at, id`);
  const ids: number[] = [];
  let current: number | undefined;
  let count: ReturnType<typeof countOn>["count"] | null = null;
  let level: number | null = null;
  let peak: number | null = null;
  let reset: number | null = null;
  function keep() {
    for (const id of [peak, reset, level]) {
      if (id !== null) ids.push(id);
    }
  }
  for (const reading of readings) {
    if (reading.series !== current) {
      keep();
      current = reading.series;
      count = null;
      level = peak = reset = null;
    }
    const next: ReturnType<typeof countOn>["count"] = countOn(
      count,
      reading.energy,
      reading.at,
    ).count;
    if (next === count) continue;
    if (next.peak === null) {
      peak = reset = null;
    } else {
      if (count?.peak === null) peak = level;
      if (count && next.level < count.level) reset = reading.id;
    }
    level = reading.id;
    count = next;
  }
  keep();
  return ids.length === 0
    ? sql`null`
    : sql.join(
        [...new Set(ids)].map((id) => sql`${id}`),
        sql`, `,
      );
}
