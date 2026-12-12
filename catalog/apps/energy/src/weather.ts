import {
  entityReadPermission,
  forecastType,
  type AppContext,
  type EntityInfo,
} from "@meetsanctum/app-sdk";
import { and, eq, gte, lt } from "drizzle-orm";
import { installation, outdoor } from "./schema.js";

export const weatherPermission = entityReadPermission(forecastType.id);
const hour = 3600000;
export function observed(entity: EntityInfo | undefined) {
  if (!entity || entity.type !== forecastType.id) return null;
  const parsed = forecastType.state.safeParse(entity.state);
  if (!parsed.success || parsed.data.current?.temperatureC == null) return null;
  return {
    source: JSON.stringify([entity.app, entity.key]),
    at: parsed.data.updatedAt,
    value: parsed.data.current.temperatureC,
  };
}

export async function sampleWeather(ctx: AppContext) {
  const db = ctx.storage.db;
  const cutoff = new Date();
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 2);
  await db.delete(outdoor).where(lt(outdoor.at, cutoff.toISOString()));
  if (!(await ctx.permissions.list()).includes(weatherPermission)) return;
  const row = await db.select().from(installation).get();
  if (!row?.settings.distribution || row.settings.outside !== "weather") return;
  const sample = observed((await ctx.entities.list(forecastType.id))[0]);
  if (!sample) return;
  const age = Date.now() - Date.parse(sample.at);
  if (age < 0 || age >= 2 * hour) return;
  const { source, at, value } = sample;
  const values = {
    id: JSON.stringify([source, at.slice(0, 13)]),
    source,
    at,
    tenths: Math.round(value * 10),
  };
  await db
    .insert(outdoor)
    .values(values)
    .onConflictDoUpdate({ target: outdoor.id, set: values });
}

export async function weatherHistory(
  ctx: AppContext,
  source: string,
  start = Date.now() - 24 * hour,
) {
  const since = new Date(start).toISOString();
  const rows = await ctx.storage.db
    .select()
    .from(outdoor)
    .where(and(eq(outdoor.source, source), gte(outdoor.at, since)))
    .orderBy(outdoor.at);
  return rows.map((row) => ({ at: row.at, value: row.tenths / 10 }));
}
