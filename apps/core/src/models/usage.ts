import type {
  ModelSourceInfo,
  ModelTokens,
  ModelUsage,
} from "@meetsanctum/app-sdk";
import { and, gte, lte, sql } from "drizzle-orm";

import type { CoreDatabase } from "../database.js";
import { modelTokens } from "./schema.js";

/** The source and model whose tokens are counted. */
type CountedModel = {
  sourceId: string;
  model: string;
  modelName: string;
};

type ModelSeries = ModelUsage["models"][number];
type EarlierSeries = { series: ModelSeries; last: number };

// A provider's display name is copied onto each daily row that uses it.
const maxModelNameLength = 256;

// The last 30 days in the home's time zone, oldest first and today last.
function lastDays(today: string) {
  const end = new Date(`${today}T00:00:00Z`);
  return Array.from({ length: 30 }, (_, index) => {
    const day = new Date(end);
    day.setUTCDate(day.getUTCDate() - (29 - index));
    return day.toISOString().slice(0, 10);
  });
}

export function createModelUsage(
  db: CoreDatabase,
  dayOf: (date: Date) => string,
  now: () => Date,
) {
  function usage(
    sourceRows: readonly Pick<ModelSourceInfo, "id" | "model" | "modelName">[],
    appIds: readonly string[],
  ): ModelUsage {
    const today = dayOf(now());
    const days = lastDays(today);
    const positions = new Map(days.map((day, index) => [day, index]));
    const emptySeries = () => days.map(() => 0);
    const sources = new Map(
      sourceRows.map(({ id, model, modelName }) => [
        id,
        {
          current: { id, model, modelName, tokens: emptySeries() },
          tokens: emptySeries(),
          earlier: new Map<string, EarlierSeries>(),
        },
      ]),
    );
    const apps = new Map(appIds.map((id) => [id, emptySeries()]));
    const checks = emptySeries();
    const counted = db
      .select()
      .from(modelTokens)
      .where(and(gte(modelTokens.day, days[0]!), lte(modelTokens.day, today)))
      .all();
    for (const row of counted) {
      const source = sources.get(row.sourceId);
      const day = positions.get(row.day);
      if (!source || day === undefined) continue;
      source.tokens[day]! += row.tokens;
      if (row.model === source.current.model) {
        source.current.tokens[day]! += row.tokens;
      } else {
        const last = row.lastUsedAt ?? Date.parse(row.day);
        let earlier = source.earlier.get(row.model);
        if (!earlier) {
          earlier = {
            series: {
              id: row.sourceId,
              model: row.model,
              modelName: row.modelName,
              tokens: emptySeries(),
            },
            last,
          };
          source.earlier.set(row.model, earlier);
        }
        earlier.series.tokens[day]! += row.tokens;
        if (last >= earlier.last) {
          earlier.last = last;
          earlier.series.modelName = row.modelName;
        }
      }
      if (row.usedBy === "check") {
        checks[day]! += row.tokens;
      } else {
        // An app's past usage stays counted after it loses access or leaves.
        const app = apps.get(row.usedBy) ?? emptySeries();
        app[day]! += row.tokens;
        apps.set(row.usedBy, app);
      }
    }
    const earlier = [...sources.values()]
      .flatMap((source) => [...source.earlier.values()])
      .sort((a, b) => b.last - a.last);
    return {
      days,
      sources: Array.from(sources, ([id, { tokens }]) => ({ id, tokens })),
      models: [
        ...Array.from(sources.values(), ({ current }) => current),
        ...earlier.map(({ series }) => series),
      ],
      apps: Array.from(apps, ([id, tokens]) => ({ id, tokens })),
      checks,
    };
  }

  /** Counts the tokens a source's model read and wrote, for what asked. */
  function count(asked: CountedModel, usedBy: string, tokens: ModelTokens) {
    const total = tokens.read + tokens.written;
    if (total <= 0) return;
    const time = now();
    const lastUsedAt = time.getTime();
    // Drop a trailing half of a surrogate pair if the cut splits it.
    const modelName = asked.modelName
      .slice(0, maxModelNameLength)
      .replace(/[\uD800-\uDBFF]$/, "");
    db.insert(modelTokens)
      .values({
        day: dayOf(time),
        sourceId: asked.sourceId,
        model: asked.model,
        modelName,
        usedBy,
        tokens: total,
        lastUsedAt,
      })
      .onConflictDoUpdate({
        target: [
          modelTokens.day,
          modelTokens.sourceId,
          modelTokens.model,
          modelTokens.usedBy,
        ],
        set: {
          tokens: sql`${modelTokens.tokens} + ${total}`,
          modelName,
          lastUsedAt,
        },
      })
      .run();
  }

  return { usage, count };
}
