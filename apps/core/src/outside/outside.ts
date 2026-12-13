import {
  forecastSchema,
  forecastType,
  outsideFreshMs,
  sameOutsideSource,
  type CapabilityInfo,
  type DeviceInfo,
  type EntityInfo,
  type HistoryPeriod,
  type HistoryStatistic,
  type OutsideChange,
  type OutsideHistory,
  type OutsideHistoryPart,
  type OutsideSettings,
  type OutsideSource,
  type OutsideTemperature,
} from "@meetsanctum/app-sdk";
import { and, asc, desc, eq, gt, inArray, lt, lte } from "drizzle-orm";
import { z } from "zod";

import type { ChangedBy, RecordActivity } from "../activity/activity.js";
import { ActionCallError } from "../app-host/errors.js";
import type { CoreDatabase } from "../database.js";
import type { DeviceChange } from "../devices/devices.js";
import type { View } from "../devices/views.js";
import type { EntityChange } from "../entities/entities.js";
import { rollUps, type Sample } from "../history/statistics.js";
import { floorTime, historyTimes as times } from "../history/time.js";
import {
  outsideChoice,
  outsideSources,
  outsideWeather,
  type OutsideSourceKind,
} from "./schema.js";

// The home's outside temperature: one reading for the whole home, from the
// source the household chose in Settings → Household, which every app and
// the Assistant read. Until someone chooses, the home follows
// the first forecast there is. The core never swaps one source for another
// or joins them: a sensor that goes quiet goes out of date, and a removed
// one leaves the home with none, which Settings says. Any reading is out of
// date once it is more than a day old. While Weather is the source and its
// history kept, each forecast's temperature is recorded, so a history read
// covers Weather as it covers a sensor, part by part.

export type OutsideReadingChange = {
  before: OutsideTemperature | null;
  after: OutsideTemperature | null;
};

export const outsideHistoryQuery = z.object({
  period: z.enum(["5m", "hour"]),
  from: z.iso.datetime({ offset: true }).transform((at) => new Date(at)),
  to: z.iso.datetime({ offset: true }).transform((at) => new Date(at)),
});

// How long the log of sources is kept, as long as hourly roll-ups.
const sourcesKeptMs = times.hoursKeptMs;
// A forecast's temperature stands for an hour; after that, with nothing
// newer, Weather's history knows nothing.
const weatherHoldsMs = times.hourMs;
// How much one history read may cover, as History's own reads.
const longestRange: Record<HistoryPeriod, number> = {
  "5m": 2 * 24 * times.hourMs,
  hour: 31 * 24 * times.hourMs,
};
const periodMs: Record<HistoryPeriod, number> = {
  "5m": times.fiveMinutesMs,
  hour: times.hourMs,
};

const everything: View = {};

type Chosen = OutsideSettings["chosen"];
type Effective = OutsideSource | null;

const isTemperatureSensor = (
  capability: CapabilityInfo,
): capability is Extract<CapabilityInfo, { kind: "sensor" }> =>
  capability.kind === "sensor" &&
  capability.features.measures === "temperature";

/** A temperature sensor's reading and when it reported it. */
function sensorReading(capability: CapabilityInfo) {
  if (!isTemperatureSensor(capability)) return null;
  const value = capability.observed?.value ?? capability.state?.value ?? null;
  return {
    temperatureC: typeof value === "number" ? value : null,
    observedAt: capability.reportedAt ?? capability.changedAt ?? null,
  };
}

/** A forecast's temperature now and when it was fetched. */
function forecastReading(entity: EntityInfo | null) {
  const forecast = forecastSchema.safeParse(entity?.state);
  if (!entity || entity.type !== forecastType.id || !forecast.success) {
    return { temperatureC: null, observedAt: null };
  }
  return {
    temperatureC: forecast.data.current?.temperatureC ?? null,
    observedAt: forecast.data.updatedAt,
  };
}

// Whether two readings differ in what an app acts on: the value, the source
// or its going out of date, not the minutes it ages.
function differs(
  a: OutsideTemperature | null,
  b: OutsideTemperature | null,
): boolean {
  if (!a || !b) return a !== b;
  return (
    a.temperatureC !== b.temperatureC ||
    a.observedAt !== b.observedAt ||
    a.outOfDate !== b.outOfDate ||
    JSON.stringify(a.source) !== JSON.stringify(b.source)
  );
}

const sourceOfRow = (row: {
  kind: OutsideSourceKind | null;
  app: string | null;
  key: string | null;
  deviceId: string | null;
  capabilityId: string | null;
}): OutsideSource | { kind: "none" } | null => {
  if (row.kind === "weather" && row.app && row.key) {
    return { kind: "weather", app: row.app, key: row.key };
  }
  if (row.kind === "device" && row.deviceId && row.capabilityId) {
    return {
      kind: "device",
      device: row.deviceId,
      capability: row.capabilityId,
    };
  }
  return row.kind === "none" ? { kind: "none" } : null;
};

const columnsOf = (source: OutsideSource | { kind: "none" } | null) => ({
  kind: source?.kind ?? null,
  app: source?.kind === "weather" ? source.app : null,
  key: source?.kind === "weather" ? source.key : null,
  deviceId: source?.kind === "device" ? source.device : null,
  capabilityId: source?.kind === "device" ? source.capability : null,
});

export function createOutside(
  db: CoreDatabase,
  options: {
    devices: {
      list(view: View): DeviceInfo[];
      get(id: string, view: View): DeviceInfo | null;
    };
    entities: {
      list(filter?: { app?: string; type?: string }): EntityInfo[];
      get(app: string, key: string): EntityInfo | null;
    };
    /** A sensor's roll-ups, which are its own device history. */
    sensorHistory: {
      statistics(
        view: View,
        query: {
          device: string;
          capability: string;
          period: HistoryPeriod;
          from: Date;
          to: Date;
        },
      ): { kept: boolean; fields: { value?: HistoryStatistic[] } };
    };
    record: RecordActivity;
    /** The reading changed: its value, its source or its going out of date. */
    onChange?: (change: OutsideReadingChange) => void;
    /** Settings changed without a reading change; clients reload their choices. */
    onSettingsChange?: (reading: OutsideTemperature | null) => void;
    log: (message: string) => void;
    now?: () => Date;
  },
) {
  const now = options.now ?? (() => new Date());
  const { log, record } = options;
  let reading: OutsideTemperature | null = null;
  let logged: Effective | undefined;
  let outOfDateTimer: NodeJS.Timeout | undefined;
  let purgeTimer: NodeJS.Timeout | undefined;
  let started = false;
  let closed = false;

  // The household's choice, read once and again after each write, since
  // every device's change asks for it.
  const readChoice = () =>
    db.select().from(outsideChoice).where(eq(outsideChoice.id, 1)).get();
  let choice = readChoice();
  const choiceRow = () => choice;

  function chosen(): Chosen {
    const row = choiceRow();
    return row ? sourceOfRow(row) : null;
  }

  function weatherHistoryKept() {
    return choiceRow()?.weatherHistoryKept ?? true;
  }

  function forecasts() {
    return options.entities.list({ type: forecastType.id });
  }

  // The source the home has now: the household's choice or, with none,
  // the first forecast there is.
  function effective(): Effective {
    const choice = chosen();
    if (choice === null) {
      const [first] = forecasts();
      return first ? { kind: "weather", app: first.app, key: first.key } : null;
    }
    return choice.kind === "none" ? null : choice;
  }

  function sensorPart(device: string, capability: string) {
    const found = options.devices.get(device, everything);
    const part = found?.capabilities.find((each) => each.id === capability);
    return found && part && isTemperatureSensor(part)
      ? { device: found, part }
      : null;
  }

  function readingOf(source: Effective): OutsideTemperature | null {
    if (!source) return null;
    let found: {
      source: OutsideTemperature["source"];
      temperatureC: number | null;
      observedAt: string | null;
    };
    if (source.kind === "weather") {
      found = {
        source,
        ...forecastReading(options.entities.get(source.app, source.key)),
      };
    } else {
      const sensor = sensorPart(source.device, source.capability);
      if (!sensor) return null;
      found = {
        source: { ...source, name: sensor.device.name },
        ...(sensorReading(sensor.part) ?? {
          temperatureC: null,
          observedAt: null,
        }),
      };
    }
    const observed = found.observedAt ? Date.parse(found.observedAt) : NaN;
    const outOfDateAt = Number.isFinite(observed)
      ? observed + outsideFreshMs
      : null;
    return {
      ...found,
      outOfDate: outOfDateAt !== null && now().getTime() >= outOfDateAt,
      outOfDateAt:
        outOfDateAt === null ? null : new Date(outOfDateAt).toISOString(),
    };
  }

  // Which source the home had when: a row each time it changes.
  function logSource(source: Effective) {
    if (logged !== undefined && sameOutsideSource(logged, source)) return;
    const last = db
      .select()
      .from(outsideSources)
      .orderBy(desc(outsideSources.at), desc(outsideSources.id))
      .limit(1)
      .get();
    const was = last ? sourceOfRow(last) : undefined;
    const wasSource = was?.kind === "none" ? null : was;
    if (was === undefined || !sameOutsideSource(wasSource ?? null, source)) {
      db.insert(outsideSources)
        .values({
          ...columnsOf(source ?? { kind: "none" }),
          kind: source?.kind ?? "none",
          at: now(),
        })
        .run();
    }
    logged = source;
  }

  // Weather's temperature, once per forecast, while it is the source and its
  // history kept; a forecast without one records nothing.
  function recordWeather(source: Effective, found: OutsideTemperature | null) {
    if (source?.kind !== "weather" || !found || found.temperatureC === null) {
      return;
    }
    if (!found.observedAt || !weatherHistoryKept()) return;
    const at = new Date(found.observedAt);
    const from = choiceRow()?.weatherHistoryFrom;
    if (from && at < from) return;
    const last = db
      .select({ at: outsideWeather.at })
      .from(outsideWeather)
      .where(
        and(
          eq(outsideWeather.app, source.app),
          eq(outsideWeather.key, source.key),
        ),
      )
      .orderBy(desc(outsideWeather.at))
      .limit(1)
      .get();
    if (last && last.at.getTime() >= at.getTime()) return;
    db.insert(outsideWeather)
      .values({
        at,
        app: source.app,
        key: source.key,
        temperatureC: found.temperatureC,
      })
      .run();
  }

  // Works out the reading again, tells of a change and waits for it to go
  // out of date. The first, as the core starts, tells nothing: it is what
  // the home had before it stopped, not a change.
  function refresh(quiet = false) {
    if (!started || closed) return;
    const source = effective();
    const after = readingOf(source);
    try {
      logSource(source);
      recordWeather(source, after);
    } catch (error) {
      log(
        `outside: the source or Weather's reading was not recorded (${error instanceof Error ? error.message : String(error)})`,
      );
    }
    const before = reading;
    reading = after;
    clearTimeout(outOfDateTimer);
    outOfDateTimer = undefined;
    if (after?.outOfDateAt && !after.outOfDate) {
      outOfDateTimer = setTimeout(
        () => refresh(),
        Math.min(
          outsideFreshMs,
          Math.max(0, Date.parse(after.outOfDateAt) - now().getTime()),
        ),
      );
      outOfDateTimer.unref?.();
    }
    if (!quiet && differs(before, after)) {
      options.onChange?.({ before, after });
    }
  }

  function purge() {
    const at = now().getTime();
    db.delete(outsideWeather)
      .where(lt(outsideWeather.at, new Date(at - times.hoursKeptMs)))
      .run();
    // The last source from before what is kept stays: it says what the
    // home had at the start of what is.
    const cutoff = new Date(at - sourcesKeptMs);
    const before = db
      .select({ id: outsideSources.id })
      .from(outsideSources)
      .where(lt(outsideSources.at, cutoff))
      .orderBy(desc(outsideSources.at), desc(outsideSources.id))
      .all();
    if (before.length > 1) {
      db.delete(outsideSources)
        .where(
          inArray(
            outsideSources.id,
            before.slice(1).map((row) => row.id),
          ),
        )
        .run();
    }
  }

  function weatherPart(
    source: Extract<OutsideSource, { kind: "weather" }>,
    from: number,
    to: number,
    period: HistoryPeriod,
  ): Pick<OutsideHistoryPart, "kept" | "statistics"> {
    if (!weatherHistoryKept()) return { kept: false, statistics: [] };
    const ms = periodMs[period];
    // Whole periods only, within the part and ended by now.
    const start = Math.ceil(from / ms) * ms;
    const end = Math.min(floorTime(to, ms), floorTime(now().getTime(), ms));
    if (start >= end) return { kept: true, statistics: [] };
    const ofSource = and(
      eq(outsideWeather.app, source.app),
      eq(outsideWeather.key, source.key),
    );
    const carried = db
      .select()
      .from(outsideWeather)
      .where(and(ofSource, lte(outsideWeather.at, new Date(start))))
      .orderBy(desc(outsideWeather.at))
      .limit(1)
      .get();
    const rows = [
      ...(carried ? [carried] : []),
      ...db
        .select()
        .from(outsideWeather)
        .where(
          and(
            ofSource,
            gt(outsideWeather.at, new Date(start)),
            lt(outsideWeather.at, new Date(end)),
          ),
        )
        .orderBy(asc(outsideWeather.at))
        .all(),
    ];
    // Each reading holds for an hour, or until the next.
    const samples: Sample[] = [];
    for (const [index, row] of rows.entries()) {
      const at = row.at.getTime();
      samples.push({ at, value: row.temperatureC });
      const next = rows[index + 1]?.at.getTime() ?? Infinity;
      if (next > at + weatherHoldsMs) {
        samples.push({ at: at + weatherHoldsMs, value: null });
      }
    }
    const statistics = [...rollUps(samples, start, end, ms)]
      .sort(([a], [b]) => a - b)
      .map(([at, rollup]) => ({
        start: new Date(at).toISOString(),
        ...rollup,
      }));
    return { kept: true, statistics };
  }

  function sensorHistoryPart(
    source: Extract<OutsideSource, { kind: "device" }>,
    from: number,
    to: number,
    period: HistoryPeriod,
  ): Pick<OutsideHistoryPart, "kept" | "statistics"> {
    try {
      const read = options.sensorHistory.statistics(
        { kinds: new Set(["sensor"]) },
        {
          device: source.device,
          capability: source.capability,
          period,
          from: new Date(from),
          to: new Date(to),
        },
      );
      const ms = periodMs[period];
      const end = Math.min(to, now().getTime());
      return {
        kept: read.kept,
        statistics: (read.fields.value ?? []).filter((statistic) => {
          const start = Date.parse(statistic.start);
          return start >= from && start + ms <= end;
        }),
      };
    } catch (error) {
      // A sensor that has since gone has no history left.
      if (error instanceof ActionCallError) {
        return { kept: false, statistics: [] };
      }
      throw error;
    }
  }

  const module = {
    /** Follows the forecast and the chosen sensor; tests start it without timers. */
    start(startOptions: { ticking?: boolean } = {}) {
      started = true;
      refresh(true);
      if (startOptions.ticking === false) return;
      purge();
      purgeTimer = setInterval(purge, times.purgeMs);
      purgeTimer.unref();
    },

    /** The reading now; null with no source. */
    temperature(): OutsideTemperature | null {
      return started ? reading : readingOf(effective());
    },

    /** The choice, the reading and what can be chosen (GET /api/outside). */
    settings(): OutsideSettings {
      const row = choiceRow();
      return {
        chosen: row ? sourceOfRow(row) : null,
        removed: row?.removedName ?? null,
        weatherHistoryKept: row?.weatherHistoryKept ?? true,
        reading: module.temperature(),
        weather: forecasts().map((entity) => ({
          app: entity.app,
          key: entity.key,
          name: entity.name,
          ...forecastReading(entity),
        })),
      };
    },

    /**
     * The household's choice (POST /api/outside/update). Not keeping
     * Weather's history deletes what was kept of it.
     */
    change(by: ChangedBy, input: OutsideChange): OutsideSettings {
      const { chosen: picked, weatherHistoryKept: kept } = input;
      if (picked?.kind === "weather") {
        const entity = options.entities.get(picked.app, picked.key);
        if (!entity || entity.type !== forecastType.id) {
          throw new ActionCallError("not_found");
        }
      }
      if (picked?.kind === "device") {
        if (!sensorPart(picked.device, picked.capability)) {
          throw new ActionCallError("not_found");
        }
      }
      const was = choiceRow();
      db.transaction(() => {
        const set = {
          ...(picked === undefined
            ? {}
            : { ...columnsOf(picked), removedName: null }),
          ...(kept === undefined ? {} : { weatherHistoryKept: kept }),
          ...(kept === true && was?.weatherHistoryKept === false
            ? { weatherHistoryFrom: now() }
            : {}),
          updatedAt: now(),
        };
        db.insert(outsideChoice)
          .values({ id: 1, ...set })
          .onConflictDoUpdate({ target: outsideChoice.id, set })
          .run();
        if (kept === false) db.delete(outsideWeather).run();
        if (picked !== undefined) {
          record({
            action: "outside.choose",
            outcome: "ok",
            personId: by.personId,
            clientId: by.clientId,
            subjectId:
              picked.kind === "device"
                ? picked.device
                : picked.kind === "weather"
                  ? picked.app
                  : undefined,
            detail: { kind: picked.kind },
          });
        }
        if (kept !== undefined && kept !== (was?.weatherHistoryKept ?? true)) {
          record({
            action: kept ? "outside.keepWeather" : "outside.forgetWeather",
            outcome: "ok",
            personId: by.personId,
            clientId: by.clientId,
          });
        }
      });
      choice = readChoice();
      const before = reading;
      refresh();
      if (!differs(before, reading)) options.onSettingsChange?.(reading);
      return module.settings();
    },

    /** The outside temperature over a range, one part per source in it. */
    history(query: z.output<typeof outsideHistoryQuery>): OutsideHistory {
      const from = query.from.getTime();
      const to = query.to.getTime();
      if (from >= to || to - from > longestRange[query.period]) {
        throw new ActionCallError("invalid_request");
      }
      const first = db
        .select()
        .from(outsideSources)
        .where(lte(outsideSources.at, query.from))
        .orderBy(desc(outsideSources.at), desc(outsideSources.id))
        .limit(1)
        .get();
      const during = db
        .select()
        .from(outsideSources)
        .where(
          and(
            gt(outsideSources.at, query.from),
            lt(outsideSources.at, query.to),
          ),
        )
        .orderBy(asc(outsideSources.at), asc(outsideSources.id))
        .all();
      const rows = [...(first ? [first] : []), ...during];
      const parts: OutsideHistoryPart[] = [];
      for (const [index, row] of rows.entries()) {
        const source = sourceOfRow(row);
        if (!source || source.kind === "none") continue;
        const partFrom = Math.max(row.at.getTime(), from);
        const partTo = Math.min(rows[index + 1]?.at.getTime() ?? to, to);
        if (partFrom >= partTo) continue;
        const read =
          source.kind === "weather"
            ? weatherPart(source, partFrom, partTo, query.period)
            : sensorHistoryPart(source, partFrom, partTo, query.period);
        const last = parts.at(-1);
        // The same source again, as after a restart, goes on the same part.
        if (
          last &&
          sameOutsideSource(last.source, source) &&
          last.to === new Date(partFrom).toISOString()
        ) {
          last.to = new Date(partTo).toISOString();
          last.statistics.push(...read.statistics);
          continue;
        }
        parts.push({
          source,
          from: new Date(partFrom).toISOString(),
          to: new Date(partTo).toISOString(),
          ...read,
        });
      }
      return {
        period: query.period,
        from: query.from.toISOString(),
        to: query.to.toISOString(),
        parts,
      };
    },

    /** A forecast published, changed or removed. */
    entityChanged(change: EntityChange) {
      if (
        change.after?.type !== forecastType.id &&
        change.before?.type !== forecastType.id
      )
        return;
      const source = chosen();
      if (
        source?.kind === "weather" &&
        source.app === change.app &&
        source.key === change.key &&
        change.before?.type === forecastType.id &&
        change.after?.type !== forecastType.id
      ) {
        db.update(outsideChoice)
          .set({
            ...columnsOf({ kind: "none" }),
            removedName: change.before.name,
            updatedAt: now(),
          })
          .where(eq(outsideChoice.id, 1))
          .run();
        choice = readChoice();
        log(
          `outside: ${change.app}/${change.key}, the outside temperature's forecast, was removed`,
        );
      }
      refresh();
    },

    /**
     * A device changed: the chosen sensor's reading, or its temperature
     * capability going away, which leaves the home with none.
     */
    deviceChanged(change: DeviceChange) {
      const source = effective();
      if (source?.kind !== "device" || source.device !== change.id) return;
      if (
        change.after === null ||
        !sensorPart(source.device, source.capability)
      ) {
        const name = change.after?.name ?? change.before?.name ?? null;
        db.update(outsideChoice)
          .set({
            ...columnsOf({ kind: "none" }),
            removedName: name,
            updatedAt: now(),
          })
          .where(eq(outsideChoice.id, 1))
          .run();
        choice = readChoice();
        log(
          `outside: ${change.id}, the outside temperature's sensor, was removed`,
        );
      }
      refresh();
    },

    close() {
      closed = true;
      clearTimeout(outOfDateTimer);
      clearInterval(purgeTimer);
    },
  };
  return module;
}

export type Outside = ReturnType<typeof createOutside>;
