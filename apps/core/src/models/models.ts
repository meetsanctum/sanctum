import {
  compare,
  type AddModelSource,
  type ChangeModelSource,
  type LookAtModelSource,
  type ModelChoice,
  type ModelSourceInfo,
  type ModelSourceLook,
  type ModelSourceShown,
  type ModelsInfo,
  type ModelTokens,
  type ModelUsage,
} from "@meetsanctum/app-sdk";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import type { ChangedBy, NewActivityEntry } from "../activity/activity.js";
import { ActionCallError } from "../app-host/errors.js";
import type { Sealer } from "../app-host/secrets.js";
import { durably, type CoreDatabase } from "../database.js";
import {
  AddressProblem,
  addressText,
  resolveHomeAddress,
} from "./addresses.js";
import { checkSource } from "./check.js";
import { ModelError, type ModelEndpoint } from "./client.js";
import {
  checkedEndpointOf,
  endpointOf,
  listModels,
  ollamaModelWhere,
  requireLocalOllama,
  warmOllama,
  type ModelFetchers,
  type SourceReach,
} from "./endpoints.js";
import { modelSources, modelTokens } from "./schema.js";

const compareNames = compare("en");

// The home's AI models: the sources the household added in Settings, one of
// them in use. The core is the only one that reaches a source or holds its
// key: a provider's key is sealed, never handed back, and goes only to that
// provider. Settings checks a source with a short question and one tool,
// and while one is in use the core asks it for its list of models every
// minute, so Settings can say when it stopped answering. Nothing falls back
// to another source on its own.

/** How often the source in use is asked whether it answers. */
const watchEveryMs = 60_000;
/** How long a check that answered spares switching to it another. */
const freshCheckMs = 5 * 60_000;
/** How long Ollama on Sanctum may take to load a model, from its disk. */
const warmWithinMs = 5 * 60_000;

type SourceRow = typeof modelSources.$inferSelect;
type SanctumReach = Extract<SourceReach, { kind: "sanctum" }>;

/** The source in use, as a turn asks it. */
export type SourceInUse = {
  id: string;
  connection: symbol;
  model: string;
  shown: ModelSourceShown;
  // What the activity log says of it.
  detail: ReturnType<typeof named>;
  // Verifies locality for Ollama and opens the key for a provider.
  endpoint: () => ModelEndpoint;
  // The last locality check found this model running on ollama.com.
  remote: boolean;
};

const providerNames = {
  openrouter: "OpenRouter",
  anthropic: "Anthropic",
  openai: "OpenAI",
} as const;
/** The source and model whose tokens are counted. */
export type CountedModel = {
  sourceId: string;
  model: string;
  modelName: string;
};

type RunningCheck = { controller: AbortController; run: Promise<void> };

// Why a source's list didn't come: a list is small, so one that takes too
// long is as good as no answer, whatever the model.
function listProblem(error: unknown) {
  const problem = error instanceof ModelError ? error.problem : "answer";
  return problem === "timeout" ? "unreachable" : problem;
}

const keyBoundTo = (id: string) => `models\0${id}`;

/** What the activity log says of a source: its model and where it runs. */
const named = (row: SourceRow) => ({
  kind: row.kind,
  model: row.modelName,
  ...(row.computer ? { computer: row.computer } : {}),
});

export function createModels(
  db: CoreDatabase,
  options: {
    sealer: Sealer;
    fetchers: ModelFetchers;
    record: (entry: NewActivityEntry) => string;
    // The home's date, such as 2026-11-24, for counting daily usage.
    dayOf: (date: Date) => string;
    // The apps that may use the home's AI model, for what Settings shows.
    appsUsing: () => { id: string; name: string }[];
    // Where the manager's Ollama answers while it runs, or null.
    sanctumUrl: () => Promise<string | null>;
    onSourceChanged?: () => void;
    log: (message: string) => void;
    now?: () => Date;
  },
) {
  const now = options.now ?? (() => new Date());
  const { dayOf } = options;
  // Checks under way, by source, and since when the one in use hasn't
  // answered: both only while the core runs.
  const checking = new Map<string, RunningCheck>();
  const stopping = new AbortController();
  let downSince: Date | undefined;
  let remote = false;
  function setAvailability(next: Date | undefined, onCloud = remote) {
    if (downSince === next && remote === onCloud) return;
    downSince = next;
    remote = onCloud;
    options.onSourceChanged?.();
  }

  let watching: AbortController | undefined;
  let watchTimer: NodeJS.Timeout | undefined;
  let initialWarm:
    | { id: string; controller: AbortController; hasStarted: boolean }
    | undefined;
  // Changes whenever the active connection leaves, including when its
  // saved source stays selected but its model or key changes.
  let connection = Symbol();
  let sanctumEndpoint: ModelEndpoint | undefined;
  const leaving = new Set<(sourceId: string) => void>();
  const left = (sourceId: string) => {
    connection = Symbol();
    sanctumEndpoint = undefined;
    if (initialWarm?.id === sourceId) {
      initialWarm.controller.abort();
      initialWarm = undefined;
    }
    for (const listener of leaving) listener(sourceId);
  };

  const rows = () =>
    db.select().from(modelSources).orderBy(modelSources.createdAt).all();

  const activeRow = () =>
    db.select().from(modelSources).where(eq(modelSources.inUse, true)).get();

  function rowOf(id: string) {
    const row = db
      .select()
      .from(modelSources)
      .where(eq(modelSources.id, id))
      .get();
    if (!row) throw new ActionCallError("not_found");
    return row;
  }

  // Ollama on Sanctum's address, as the manager last gave it: the same name
  // for as long as the service runs.
  let sanctumUrl: string | null = null;
  // Each lookup's number, so one that settles after a newer one started
  // leaves the newer one's address be, whether it found one or failed. A
  // lookup that found the address still answers with it.
  let lookups = 0;
  function cachedSanctumReach(): SanctumReach {
    if (!sanctumUrl)
      throw new ModelError("unreachable", "Ollama isn't running");
    return { kind: "sanctum", url: sanctumUrl };
  }

  async function sanctumReach(signal?: AbortSignal): Promise<SanctumReach> {
    const lookup = ++lookups;
    const url = await options.sanctumUrl().catch(() => null);
    signal?.throwIfAborted();
    if (lookup === lookups && url !== sanctumUrl) {
      sanctumUrl = url;
      sanctumEndpoint = undefined;
    }
    return url ? { kind: "sanctum", url } : cachedSanctumReach();
  }

  // How a source is reached now, asking the manager for Ollama's address.
  async function reachNow(row: SourceRow, signal?: AbortSignal) {
    return row.kind === "sanctum" ? sanctumReach(signal) : reachOf(row);
  }

  function reachOf(row: SourceRow): SourceReach {
    if (row.kind === "sanctum") return cachedSanctumReach();
    if (row.kind === "computer") {
      return {
        kind: "computer",
        address: { host: row.host!, port: row.port! },
      };
    }
    let key: string;
    try {
      key = options.sealer.open(keyBoundTo(row.id), row.sealedKey!);
    } catch {
      options.log(`models: ${row.id}'s key doesn't open with this core's key`);
      throw new ModelError("key", "the key doesn't open");
    }
    return { kind: row.kind, key };
  }

  function tokenTotals(tokens: readonly number[]) {
    return {
      today: tokens.at(-1) ?? 0,
      month: tokens.reduce((sum, each) => sum + each, 0),
    };
  }

  function infoOf(row: SourceRow, tokens: number[]): ModelSourceInfo {
    return {
      id: row.id,
      kind: row.kind,
      model: row.model,
      modelName: row.modelName,
      ...(row.computer ? { computer: row.computer } : {}),
      ...(row.host && row.port
        ? { address: addressText({ host: row.host, port: row.port }) }
        : {}),
      ...(row.keyEnd ? { keyEnd: row.keyEnd } : {}),
      inUse: row.inUse,
      ...(row.check ? { check: row.check } : {}),
      ...(checking.has(row.id) ? { checking: true } : {}),
      ...(row.inUse && downSince ? { downSince: downSince.toISOString() } : {}),
      ...(row.inUse && (row.kind === "computer" || row.kind === "sanctum")
        ? { remote }
        : {}),
      tokens: tokenTotals(tokens),
    };
  }

  // The last 30 days in the home's time zone, oldest first and today last.
  function lastDays() {
    const today = new Date(`${dayOf(now())}T00:00:00Z`);
    return Array.from({ length: 30 }, (_, back) => {
      const day = new Date(today);
      day.setUTCDate(day.getUTCDate() - (29 - back));
      return day.toISOString().slice(0, 10);
    });
  }

  /**
   * The tokens each day of the last 30, by source and model, by what asked.
   * Each source's model now comes first, then the models it had before, the
   * most recently used first.
   */
  function usage(
    sourceRows: readonly SourceRow[],
    appIds: readonly string[],
  ): ModelUsage {
    const days = lastDays();
    const positions = new Map(days.map((day, index) => [day, index]));
    const emptySeries = () => days.map(() => 0);
    type ModelSeries = { modelName: string; tokens: number[]; last: number };
    const sources = new Map(
      sourceRows.map((row) => [
        row.id,
        new Map<string, ModelSeries>([
          [
            row.model,
            { modelName: row.modelName, tokens: emptySeries(), last: 0 },
          ],
        ]),
      ]),
    );
    const apps = new Map(appIds.map((id) => [id, emptySeries()]));
    const checks = emptySeries();
    const counted = db
      .select()
      .from(modelTokens)
      .where(
        and(gte(modelTokens.day, days[0]!), lte(modelTokens.day, days.at(-1)!)),
      )
      .orderBy(modelTokens.day)
      .all();
    for (const row of counted) {
      const models = sources.get(row.sourceId);
      const day = positions.get(row.day);
      if (!models || day === undefined) continue;
      let model = models.get(row.model);
      if (!model) {
        model = { modelName: row.modelName, tokens: emptySeries(), last: 0 };
        models.set(row.model, model);
      }
      model.tokens[day]! += row.tokens;
      model.last = day;
      // An earlier model goes by the name it had when it was last used.
      if (row.modelName && row.model !== models.keys().next().value) {
        model.modelName = row.modelName;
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
    return {
      days,
      sources: Array.from(sources, ([id, models]) => {
        const [current, ...before] = models;
        before.sort(([, a], [, b]) => b.last - a.last);
        return [current!, ...before].map(([model, { modelName, tokens }]) => ({
          id,
          model,
          modelName,
          tokens,
        }));
      }).flat(),
      apps: Array.from(apps, ([id, tokens]) => ({ id, tokens })),
      checks,
    };
  }

  function info(): ModelsInfo {
    const sources = rows();
    const apps = options
      .appsUsing()
      .sort((a, b) => compareNames(a.name, b.name));
    const daily = usage(
      sources,
      apps.map(({ id }) => id),
    );
    const appTokens = new Map(daily.apps.map(({ id, tokens }) => [id, tokens]));
    return {
      sources: sources.map((row) =>
        infoOf(
          row,
          daily.sources.find(
            (each) => each.id === row.id && each.model === row.model,
          )!.tokens,
        ),
      ),
      apps: apps.map(({ id, name }) => ({
        id,
        name,
        tokens: tokenTotals(appTokens.get(id)!),
      })),
      usage: daily,
    };
  }

  /** The source in use, or null when there's none. */
  function inUse(): SourceInUse | null {
    const row = activeRow();
    if (!row) return null;
    const currentConnection = connection;
    return {
      id: row.id,
      connection: currentConnection,
      model: row.model,
      shown: {
        name:
          row.kind === "sanctum"
            ? "Sanctum"
            : row.kind === "computer"
              ? (row.computer ?? "Computer")
              : providerNames[row.kind],
        model: row.modelName,
        inHome: row.kind === "computer" || row.kind === "sanctum",
        ...(downSince ? { downSince: downSince.toISOString() } : {}),
      },
      detail: named(row),
      endpoint: () => {
        const makeEndpoint = () =>
          checkedEndpointOf(reachOf(row), options.fetchers, row.model, () => {
            if (currentConnection === connection)
              setAvailability(downSince ?? now(), true);
          });
        return row.kind === "sanctum" && currentConnection === connection
          ? (sanctumEndpoint ??= makeEndpoint())
          : makeEndpoint();
      },
      remote,
    };
  }

  /** Counts the tokens a source's model read and wrote, for what asked. */
  function count(asked: CountedModel, usedBy: string, tokens: ModelTokens) {
    const total = tokens.read + tokens.written;
    if (total <= 0) return;
    db.insert(modelTokens)
      .values({
        day: dayOf(now()),
        sourceId: asked.sourceId,
        model: asked.model,
        modelName: asked.modelName,
        usedBy,
        tokens: total,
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
          modelName: asked.modelName,
        },
      })
      .run();
  }

  async function reachFor(request: LookAtModelSource): Promise<SourceReach> {
    if (request.kind === "sanctum") return sanctumReach();
    if (request.kind === "computer") {
      return {
        kind: "computer",
        address: await resolveHomeAddress(request.address),
      };
    }
    return { kind: request.kind, key: request.key.trim() };
  }

  async function look(request: LookAtModelSource): Promise<ModelSourceLook> {
    let reach: SourceReach;
    try {
      reach = await reachFor(request);
    } catch (error) {
      if (error instanceof AddressProblem) {
        return { found: false, problem: error.problem };
      }
      if (error instanceof ModelError) {
        return { found: false, problem: listProblem(error) };
      }
      throw error;
    }
    const address =
      reach.kind === "computer" ? addressText(reach.address) : undefined;
    try {
      const models = await listModels(reach, options.fetchers);
      return { found: true, models, ...(address ? { address } : {}) };
    } catch (error) {
      const problem = listProblem(error);
      return { found: false, problem, ...(address ? { address } : {}) };
    }
  }

  async function choicesForSave(reach: SourceReach): Promise<ModelChoice[]> {
    try {
      return await listModels(reach, options.fetchers);
    } catch (error) {
      throw new ActionCallError(
        error instanceof ModelError && error.problem === "key"
          ? "forbidden"
          : "unavailable",
      );
    }
  }

  function cancelWatch() {
    watching?.abort();
    watching = undefined;
  }

  function cancelCheck(id: string) {
    checking.get(id)?.controller.abort();
    checking.delete(id);
  }

  /** Runs a check of a source, once at a time, and keeps how it went. */
  function startCheck(row: SourceRow) {
    const { id } = row;
    if (checking.has(id)) return;
    if (row.inUse) cancelWatch();
    const controller = new AbortController();
    const signal = AbortSignal.any([stopping.signal, controller.signal]);
    const run = (async () => {
      let result: Awaited<ReturnType<typeof checkSource>>;
      try {
        const reach = await reachNow(row, signal);
        if (reach.kind === "computer" || reach.kind === "sanctum") {
          await requireLocalOllama(reach, options.fetchers, row.model, signal);
        }
        signal.throwIfAborted();
        result = await checkSource({
          endpoint: endpointOf(reach, options.fetchers),
          model: row.model,
          inHome: reach.kind === "computer" || reach.kind === "sanctum",
          now,
          signal,
        });
      } catch (error) {
        const problem = error instanceof ModelError ? error.problem : "answer";
        result = {
          check: {
            at: now().toISOString(),
            outcome: "failed",
            problem,
            tokens: 0,
          },
        };
      }
      if (signal.aborted) return;
      const current = rowOf(id);
      durably(db, () => {
        db.update(modelSources)
          .set({ check: result.check })
          .where(eq(modelSources.id, id))
          .run();
        if (result.tokens) {
          count(
            { sourceId: id, model: row.model, modelName: row.modelName },
            "check",
            result.tokens,
          );
        }
      });
      if (current.inUse) {
        if (result.check.problem === "remote")
          setAvailability(downSince ?? now(), true);
        else if (result.check.outcome !== "failed")
          setAvailability(undefined, false);
        else if (result.check.problem === "unreachable" && !downSince)
          setAvailability(now());
      }
    })()
      .catch((error: unknown) => {
        options.log(
          `models: checking ${id} failed (${error instanceof Error ? error.message : String(error)})`,
        );
      })
      .finally(() => {
        if (checking.get(id)?.controller === controller) checking.delete(id);
      });
    checking.set(id, { controller, run });
  }

  async function add(request: AddModelSource, by: ChangedBy) {
    let reach: SourceReach;
    try {
      reach = await reachFor(request);
    } catch (error) {
      if (error instanceof AddressProblem) {
        throw new ActionCallError("invalid_request");
      }
      if (error instanceof ModelError) throw new ActionCallError("unavailable");
      throw error;
    }
    const choices = await choicesForSave(reach);
    const choice = choices.find((each) => each.id === request.model);
    if (!choice) throw new ActionCallError("not_found");
    const id = randomUUID();
    const row: SourceRow = {
      id,
      kind: request.kind,
      model: choice.id,
      modelName: choice.name,
      computer: request.kind === "computer" ? request.computer.trim() : null,
      host: reach.kind === "computer" ? reach.address.host : null,
      port: reach.kind === "computer" ? reach.address.port : null,
      sealedKey:
        reach.kind === "computer" || reach.kind === "sanctum"
          ? null
          : options.sealer.seal(keyBoundTo(id), reach.key),
      keyEnd:
        reach.kind === "computer" || reach.kind === "sanctum"
          ? null
          : reach.key.slice(-4),
      inUse: false,
      check: null,
      createdAt: now(),
    };
    durably(db, () => {
      // A source added while none is in use is the one the household
      // wants: the first, or one added after the one in use was removed.
      row.inUse = !activeRow();
      db.insert(modelSources).values(row).run();
      options.record({
        action: "models.add",
        outcome: "ok",
        ...by,
        subjectId: id,
        detail: named(row),
      });
    });
    if (row.inUse) options.onSourceChanged?.();
    startCheck(row);
    return { ...info(), addedSourceId: id };
  }

  function use(id: string, by: ChangedBy) {
    const row = rowOf(id);
    if (row.inUse) return info();
    const before = activeRow();
    durably(db, () => {
      db.update(modelSources).set({ inUse: false }).run();
      db.update(modelSources)
        .set({ inUse: true })
        .where(eq(modelSources.id, id))
        .run();
      options.record({
        action: "models.use",
        outcome: "ok",
        ...by,
        subjectId: id,
        detail: named(row),
      });
    });
    cancelWatch();
    downSince = undefined;
    remote = false;
    if (before) left(before.id);
    options.onSourceChanged?.();
    // Reuse a recent provider answer to avoid another billed question. An
    // Ollama check also verifies that the selected model is still local.
    const check = row.check;
    const isFresh =
      row.kind !== "computer" &&
      row.kind !== "sanctum" &&
      check?.outcome === "answered" &&
      now().getTime() - Date.parse(check.at) < freshCheckMs;
    if (isFresh) void watchInUse();
    else startCheck({ ...row, inUse: true });
    return info();
  }

  async function change(id: string, request: ChangeModelSource, by: ChangedBy) {
    const row = rowOf(id);
    const set: Partial<SourceRow> = {};
    if (request.computer !== undefined) {
      if (row.kind !== "computer") throw new ActionCallError("invalid_request");
      set.computer = request.computer.trim();
    }
    const changesConnection =
      request.model !== undefined || request.key !== undefined;
    if (changesConnection) {
      let reach: SourceReach;
      if (request.key === undefined) {
        try {
          reach = await reachNow(row);
        } catch (error) {
          if (error instanceof ModelError) {
            throw new ActionCallError(
              error.problem === "key" ? "forbidden" : "unavailable",
            );
          }
          throw error;
        }
      } else {
        if (row.kind === "computer" || row.kind === "sanctum")
          throw new ActionCallError("invalid_request");
        const key = request.key.trim();
        reach = { kind: row.kind, key };
        set.sealedKey = options.sealer.seal(keyBoundTo(id), key);
        set.keyEnd = key.slice(-4);
      }
      const choices = await choicesForSave(reach);
      const choice = choices.find(
        (each) => each.id === (request.model ?? row.model),
      );
      if (request.model !== undefined && !choice)
        throw new ActionCallError("not_found");
      if (choice) {
        set.model = choice.id;
        set.modelName = choice.name;
      }
      set.check = null;
    }
    if (Object.keys(set).length === 0) return info();
    const current = rowOf(id);
    if (
      changesConnection &&
      (row.model !== current.model || row.sealedKey !== current.sealedKey)
    ) {
      throw new ActionCallError("conflict");
    }
    const changed = { ...current, ...set };
    durably(db, () => {
      db.update(modelSources).set(set).where(eq(modelSources.id, id)).run();
      options.record({
        action: "models.change",
        outcome: "ok",
        ...by,
        subjectId: id,
        detail: {
          ...named(changed),
          ...(request.key !== undefined ? { key: true } : {}),
        },
      });
    });
    if (changesConnection) {
      if (changed.inUse) {
        downSince = undefined;
        remote = false;
        left(id);
      }
      cancelCheck(id);
      startCheck(changed);
    }
    if (changed.inUse) options.onSourceChanged?.();
    return info();
  }

  function remove(id: string, by: ChangedBy) {
    const row = rowOf(id);
    durably(db, () => {
      db.delete(modelSources).where(eq(modelSources.id, id)).run();
      db.delete(modelTokens).where(eq(modelTokens.sourceId, id)).run();
      options.record({
        action: "models.remove",
        outcome: "ok",
        ...by,
        subjectId: id,
        detail: named(row),
      });
    });
    cancelCheck(id);
    if (row.inUse) {
      cancelWatch();
      downSince = undefined;
      remote = false;
      left(id);
      options.onSourceChanged?.();
    }
    return info();
  }

  /** Asks the source in use for its list, to know whether it answers. */
  async function watchInUse() {
    const row = activeRow();
    if (!row || watching || checking.has(row.id) || stopping.signal.aborted)
      return;
    const controller = new AbortController();
    watching = controller;
    try {
      const { signal } = controller;
      const reach = await reachNow(row, signal);
      let where: Awaited<ReturnType<typeof ollamaModelWhere>> | undefined;
      if (reach.kind === "computer" || reach.kind === "sanctum") {
        where = await ollamaModelWhere(
          reach,
          options.fetchers,
          row.model,
          signal,
        );
      } else {
        await listModels(reach, options.fetchers, signal);
      }
      if (signal.aborted) return;
      if (where === "remote") {
        setAvailability(downSince ?? now(), true);
        return;
      }
      setAvailability(undefined, false);
      const warmup = initialWarm;
      if (
        reach.kind === "sanctum" &&
        warmup?.id === row.id &&
        !warmup.hasStarted &&
        where === "here"
      ) {
        warmup.hasStarted = true;
        void warm(row, reach, warmup.controller.signal);
      }
    } catch {
      if (!controller.signal.aborted && !downSince) setAvailability(now());
    } finally {
      if (watching === controller) watching = undefined;
    }
  }

  // Ollama on Sanctum keeps the model in use loaded once it has it, so the
  // first question after a restart doesn't wait for it to load. A model on
  // a computer or with a provider isn't Sanctum's to keep.
  async function warm(
    row: SourceRow,
    reach: SanctumReach,
    cancelled: AbortSignal,
  ) {
    const signal = AbortSignal.any([
      cancelled,
      stopping.signal,
      AbortSignal.timeout(warmWithinMs),
    ]);
    try {
      await warmOllama(options.fetchers.home, reach.url, row.model, signal);
    } catch (error) {
      if (cancelled.aborted || stopping.signal.aborted) return;
      options.log(
        `models: Ollama on Sanctum didn't load ${row.model} (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  }

  /** The models a source offers now, to change to another. */
  async function modelsOf(id: string): Promise<ModelSourceLook> {
    const row = rowOf(id);
    try {
      return {
        found: true,
        models: await listModels(await reachNow(row), options.fetchers),
      };
    } catch (error) {
      const problem = listProblem(error);
      return { found: false, problem };
    }
  }

  return {
    info,
    inUse,
    count,
    /** Hears when the active source leaves or changes its model or key. */
    onLeaving(listener: (sourceId: string) => void) {
      leaving.add(listener);
      return () => void leaving.delete(listener);
    },
    look,
    modelsOf,
    add,
    check(id: string) {
      startCheck(rowOf(id));
      return info();
    },
    use,
    change,
    remove,
    /**
     * A step of starting: has Ollama on Sanctum load the model in use, and
     * begins watching the source in use.
     */
    start() {
      const row = activeRow();
      if (row?.kind === "sanctum") {
        initialWarm = {
          id: row.id,
          controller: new AbortController(),
          hasStarted: false,
        };
      }
      void watchInUse();
      watchTimer = setInterval(() => void watchInUse(), watchEveryMs);
      watchTimer.unref();
    },
    /** A step of stopping: ends the watch and any checks under way. */
    async stop() {
      clearInterval(watchTimer);
      cancelWatch();
      stopping.abort();
      await Promise.allSettled([...checking.values()].map(({ run }) => run));
    },
  };
}

export type Models = ReturnType<typeof createModels>;
