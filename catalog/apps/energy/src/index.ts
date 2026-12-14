import {
  ActionError,
  defineAction,
  defineApp,
  forecastType,
  readPermission,
  sensorHistoryPermission,
  type AppContext,
} from "@meetsanctum/app-sdk";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  change,
  snapshot,
  stored,
  type Sensor,
  type Setup,
  type Entry,
} from "./model.js";
import {
  observed,
  sampleWeather,
  weatherHistory,
  weatherPermission,
} from "./weather.js";
import { historyResult, temperatureHistory } from "./history.js";
import { oil } from "./oil.js";
import { installation, ledger } from "./schema.js";
import { energyWords, translated } from "./words.js";

import { customName } from "./equipment.js";

const sensorsPermission = readPermission("sensor");

const home = 1;
const tankId = 1;
function initial(language: "en" | "de"): Setup {
  const w = energyWords[language];
  return {
    source: null,
    sourceName: w.source,
    distribution: null,
    distributionName: w.distribution,
    flow: null,
    back: null,
    outside: "weather",
    tank: false,
    battery: false,
    tankName: w.tank,
    capacity: 4000,
    reserve: 300,
    lead: 14,
    currency: "CHF",
    batteryName: w.battery,
    batteryCapacity: 13.5,
    charge: null,
  };
}
async function load(
  db: Pick<AppContext["storage"]["db"], "select">,
  language: "en" | "de",
) {
  const row = await db
    .select()
    .from(installation)
    .where(eq(installation.id, home))
    .get();
  const records = await db
    .select()
    .from(ledger)
    .where(eq(ledger.tankId, tankId))
    .orderBy(ledger.id);
  return {
    settings: row ? stored(row.settings) : initial(language),
    revision: row?.revision ?? 0,
    entries: records.map((r) => r.event),
  };
}
async function temperatures(
  ctx: AppContext,
  settings: Setup,
  previewWeather = false,
) {
  const allowed = await ctx.permissions.list();
  const canReadSensors = allowed.includes(sensorsPermission);
  const canReadWeather = allowed.includes(weatherPermission);
  const sensors: Sensor[] = [];
  if (canReadSensors)
    for (const device of await ctx.devices.list()) {
      const probes = device.capabilities.filter(
        (p) => p.kind === "sensor" && p.features.measures === "temperature",
      );
      for (const part of probes) {
        if (part.kind !== "sensor" || part.features.measures !== "temperature")
          continue;
        sensors.push({
          device: device.id,
          capability: part.id,
          intervalMinutes: null,
          name: probes.length > 1 ? device.name + " · " + part.id : device.name,
          value: part.readingError ? null : (part.state?.value ?? null),
          at: part.reportedAt ?? null,
          available: device.availability === "online",
        });
      }
    }
  let weather = null;
  if (canReadWeather && (settings.outside === "weather" || previewWeather)) {
    const [entity] = await ctx.entities.list(forecastType.id);
    weather = observed(entity);
  }
  return {
    sensors,
    weather,
    canReadHistory: allowed.includes(sensorHistoryPermission),
    canReadWeather,
    canReadSensors,
  };
}

const read = defineAction({
  id: "energy.overview",
  title: translated((w) => w.read),
  tier: "read",
  input: z.object({
    weatherHistory: z.boolean().optional(),
    previewWeather: z.boolean().optional(),
  }),
  output: snapshot,
  async run(ctx, input) {
    const clock = await ctx.clock();
    const state = await load(ctx.storage.db, clock.language);
    const current = await temperatures(
      ctx,
      state.settings,
      input.previewWeather,
    );
    return {
      ...state,
      today: clock.date(),
      ...current,
      weatherHistory:
        current.weather &&
        state.settings.outside === "weather" &&
        state.settings.distribution &&
        input.weatherHistory !== false
          ? await weatherHistory(ctx, current.weather.source)
          : [],
    };
  },
});

const history = defineAction({
  id: "energy.history",
  title: translated((w) => w.temperatureHistory),
  tier: "read",
  input: z.object({ period: z.enum(["day", "week"]) }),
  output: historyResult,
  async run(ctx, input) {
    const row = await ctx.storage.db.select().from(installation).get();
    if (!row?.settings.distribution)
      return { times: [], flow: [], back: [], outside: [], disabled: [] };
    const current = await temperatures(ctx, row.settings);
    return temperatureHistory(
      ctx,
      row.settings,
      current,
      input.period === "week",
    );
  },
});

function conflict(): never {
  throw new ActionError("conflict");
}
function validateRecord(
  settings: Setup,
  entries: Entry[],
  next: Entry,
  today: string,
) {
  if (
    !settings.tank ||
    next.date > today ||
    next.date < (entries.at(-1)?.date ?? "") ||
    next.date < "1900-01-01"
  )
    conflict();
  if (
    next.kind === "reading" &&
    next.unitCost !== null &&
    entries.length &&
    !next.correction
  )
    conflict();
  try {
    oil(settings, [...entries, next], today);
  } catch {
    conflict();
  }
}

const write = defineAction({
  id: "energy.update",
  title: translated((w) => w.write),
  tier: "write",
  input: z.object({ revision: z.number().int().nonnegative(), change }),
  output: z.object({ revision: z.number() }),
  async run(ctx, input) {
    const clock = await ctx.clock();
    const update = input.change;
    await ctx.storage.db.transaction(async (tx) => {
      const state = await load(tx, clock.language);
      if (state.revision !== input.revision) conflict();
      const w = energyWords[clock.language];
      const settings =
        update.type === "setup"
          ? {
              ...update.settings,
              sourceName:
                customName(
                  update.settings.sourceName,
                  "source",
                  update.settings.source,
                ) || w[update.settings.source ?? "source"],
              distributionName:
                customName(
                  update.settings.distributionName,
                  "distribution",
                  update.settings.distribution,
                ) || w[update.settings.distribution ?? "distribution"],
              tankName:
                customName(update.settings.tankName, "tank", "tank") || w.tank,
              batteryName:
                customName(update.settings.batteryName, "battery", "battery") ||
                w.battery,
            }
          : state.settings;
      if (update.type === "setup") {
        if (settings.reserve >= settings.capacity) conflict();
        if (
          settings.flow &&
          settings.back &&
          settings.flow.device === settings.back.device &&
          settings.flow.capability === settings.back.capability
        )
          conflict();
        if (
          state.entries.length &&
          (settings.capacity !== state.settings.capacity ||
            settings.currency !== state.settings.currency)
        )
          conflict();
      } else {
        validateRecord(settings, state.entries, update.entry, clock.date());
        await tx.insert(ledger).values({ tankId, event: update.entry });
      }
      const values = { revision: state.revision + 1, settings };
      if (state.revision === 0)
        await tx.insert(installation).values({ id: home, ...values });
      else
        await tx
          .update(installation)
          .set(values)
          .where(eq(installation.id, home));
    });
    return { revision: input.revision + 1 };
  },
});

const collect = defineAction({
  id: "energy.observe",
  title: translated((w) => w.observe),
  tier: "write",
  input: z.object({}),
  output: z.object({}),
  async run(ctx) {
    await sampleWeather(ctx);
    return {};
  },
});
export default defineApp({
  id: "sanctum.energy",
  name: translated((w) => w.name),
  summary: translated((w) => w.summary),
  version: "0.2.0",
  core: "^2.3.0",
  icon: { glyph: "zap", color: "sun" },
  pages: ["main"],
  migrations: "migrations",
  actions: [read, write, collect, history],
  events: [],
  async start(ctx) {
    await ctx.jobs.schedule({
      key: "weather",
      action: collect,
      input: {},
      when: { every: 3600 },
    });
    await ctx.jobs.schedule({
      key: "weather-start",
      action: collect,
      input: {},
      when: { at: new Date().toISOString() },
    });
  },
  permissions: [
    {
      id: sensorsPermission,
      reason: translated((w) => w.sensorReason),
      startsOn: true,
    },
    {
      id: sensorHistoryPermission,
      reason: translated((w) => w.historyReason),
      startsOn: true,
    },
    {
      id: weatherPermission,
      reason: translated((w) => w.weatherReason),
      startsOn: true,
    },
  ],
});
