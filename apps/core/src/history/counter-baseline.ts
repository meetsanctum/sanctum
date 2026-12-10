import { sql, type SQL } from "drizzle-orm";

import type { CoreDatabase } from "../database.js";
import { historySeries, historyStates } from "./schema.js";
import { countOn } from "./statistics.js";
import { historyTimes } from "./time.js";

/**
 * The readings that reconstruct each counter at `before`: its accepted
 * level, and, while recovering from a reset, the peak and the last reset.
 * The reset keeps a level above half the peak from looking like noise.
 * Recovery reaches back an hour, seeded by the last known reading before
 * it. Cleanup retains the readings that reconstruct that recovery.
 */
export function countedFrom(db: CoreDatabase, series: SQL, before: number) {
  const from = before - historyTimes.hourMs;
  // Keep series outermost so the index uses both bounds of each time range.
  const readings = db.all<{
    id: number;
    series: number;
    at: number;
    energy: number;
  }>(sql`
    select h.id, h.series_id as series, h.at,
      json_extract(h.state, '$.energy') as energy
    from ${historySeries} s
    cross join ${historyStates} h
    where s.id in (${series}) and h.series_id = s.id
      and h.at < ${before}
      and h.at >= coalesce((
        select seed.at from ${historyStates} seed
        where seed.series_id = s.id and seed.at < ${from}
          and seed.availability != 'offline'
          and json_type(seed.state, '$.energy') in ('integer', 'real')
        order by seed.at desc, seed.id desc limit 1
      ), ${from})
      and h.availability != 'offline'
      and json_type(h.state, '$.energy') in ('integer', 'real')
    order by h.series_id, h.at, h.id`);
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
