import {
  cycleSettingsRange,
  deviceTypeTraits,
  finishedForMs,
  type CycleRule,
  type CycleSettings,
  type DeviceCycle,
  type DeviceCycleSettings,
  type DeviceInfo,
} from "@meetsanctum/app-sdk";
import { eq, isNotNull } from "drizzle-orm";
import { z } from "zod";

import type { ChangedBy, RecordActivity } from "../activity/activity.js";
import { durably, type CoreDatabase } from "../database.js";
import { ActionCallError } from "../app-host/errors.js";
import {
  learnIdlePower,
  noIdleDraws,
  sustainedIdlePower,
  type IdleDraws,
} from "./idle-power.js";
import { devices as deviceTable, type StoredCycle } from "./schema.js";

// A washing machine's, a dryer's or a dishwasher's cycle, from what its plug
// draws, by its type's rule (device-types.ts): it runs once it has drawn
// over its running line for long enough, and it has finished once it has
// stayed under its finished line for longer than its programmes pause. It
// says Finished for 12 hours, or until it runs again. Turned off while it
// runs, or unheard from for longer than it could be sure of finishing, it
// was cut short, not finished. Every client and the activity log
// read the one answer the core keeps on the device, which a restart
// neither loses nor repeats: a wait under way when it stopped goes on.
//
// Its type's rule fits most machines. One that draws a few watts while it
// idles, as with its display on, finishes a little above that, learnt from
// what it held for minutes in the last hour it idled; and the household may
// set its own lines and wait from its menu in Settings → Devices, each in
// place of the type's.

const minute = 60_000;
// How far above what it draws while idle its finished line sits.
const standbyMargin = 3;
// How long what it draws may be unknown while it runs, as while its plug
// is offline, and its cycle still go on: a driver's restart or an app's
// update takes a few minutes. Past that, or past its finished wait where
// that is longer, it may have finished unseen, so a quiet reading then
// says it was cut short, not that it has just finished.
const unknownForMs = 15 * minute;

/**
 * The rule a machine goes by: its type's, with the household's own values
 * in place of the type's, and, where the household set no finished line,
 * one a little above what it draws while idle where that is higher, always
 * under its running line: a finished line of the household's own that a
 * new type's running line no longer clears is kept, but not gone by.
 */
export function cycleRuleOf(
  rule: CycleRule,
  own: Partial<CycleSettings> | null,
  standby: number | undefined,
): CycleRule {
  const startWatts = own?.startWatts ?? rule.startWatts;
  const learnt =
    standby === undefined
      ? rule.finishWatts
      : Math.max(rule.finishWatts, standby + standbyMargin);
  const ceiling =
    standby !== undefined && standby < startWatts
      ? startWatts - Math.min(1, (startWatts - standby) / 2)
      : startWatts - 1;
  return {
    startWatts,
    startForMs: rule.startForMs,
    finishWatts:
      own?.finishWatts !== undefined && own.finishWatts < startWatts
        ? own.finishWatts
        : Math.min(learnt, ceiling),
    finishForMs: own?.finishForMs ?? rule.finishForMs,
  };
}

/** A changed power line starts its pending wait anew. */
function resetCycleWaits(
  stored: StoredCycle | null,
  before: CycleRule,
  after: CycleRule,
): StoredCycle | null {
  if (!stored) return null;
  const cycle = { ...stored };
  if (before.startWatts !== after.startWatts) delete cycle.above;
  if (before.finishWatts !== after.finishWatts) delete cycle.below;
  return cycle;
}

const idle: StoredCycle = { state: "idle", since: null };

/** What a machine says now: whether its plug is on, and what it draws, if known. */
export type CycleReading = { on: boolean; watts: number | null };

/**
 * Where a machine is in its cycle after `reading` at `now`, when it must be
 * looked at again (`dueAt`) and what it did, if anything.
 */
export function nextCycle(
  stored: StoredCycle | null,
  rule: CycleRule,
  reading: CycleReading,
  now: number,
): {
  cycle: StoredCycle;
  dueAt: number | null;
  did: "started" | "finished" | null;
} {
  let cycle: StoredCycle = { ...(stored ?? idle) };
  let did: "started" | "finished" | null = null;
  const at = (iso: string | undefined | null) =>
    iso ? Date.parse(iso) : Number.NaN;
  const iso = new Date(now).toISOString();

  if (cycle.state === "finished" && now - at(cycle.since) >= finishedForMs) {
    cycle = { ...idle };
  }
  if (!reading.on) {
    // Cut short, not finished; what had finished still has.
    cycle =
      cycle.state === "running"
        ? { ...idle }
        : { state: cycle.state, since: cycle.since };
  } else if (reading.watts === null) {
    // Since when it is unknown, kept so a long silence can't end in a
    // Finished for a programme that ended long before.
    if (cycle.state === "running") cycle.unknown ??= iso;
  } else {
    const { watts } = reading;
    if (cycle.state === "running" && cycle.unknown) {
      const lost =
        now - at(cycle.unknown) > Math.max(unknownForMs, rule.finishForMs);
      delete cycle.unknown;
      // Quiet after a long silence: cut short. Still drawing, it runs on.
      if (lost && watts < rule.finishWatts) cycle = { ...idle };
    }
    if (cycle.state === "running") {
      if (watts < rule.finishWatts) {
        const below = cycle.below ?? iso;
        if (now - at(below) >= rule.finishForMs) {
          cycle = { state: "finished", since: iso };
          did = "finished";
        } else {
          cycle.below = below;
        }
      } else {
        delete cycle.below;
      }
    } else if (watts > rule.startWatts) {
      const above = cycle.above ?? iso;
      if (now - at(above) >= rule.startForMs) {
        // It has run since it began drawing.
        cycle = { state: "running", since: above };
        did = "started";
      } else {
        cycle.above = above;
      }
    } else {
      delete cycle.above;
    }
  }

  const due = [
    reading.watts !== null && cycle.above
      ? at(cycle.above) + rule.startForMs
      : null,
    reading.watts !== null && cycle.below
      ? at(cycle.below) + rule.finishForMs
      : null,
    cycle.state === "finished" ? at(cycle.since) + finishedForMs : null,
  ].filter((each): each is number => each !== null && !Number.isNaN(each));
  return {
    cycle: cycle.state === "idle" && !cycle.above ? idle : cycle,
    dueAt: due.length > 0 ? Math.min(...due) : null,
    did,
  };
}

/**
 * What a machine's cycle is to clients: only while it runs or has finished,
 * and only while it is of a type that runs a programme. Its 12 hours of
 * Finished end by the core's timer.
 */
export function shownCycle(
  stored: StoredCycle | null,
  type: string,
): DeviceCycle | undefined {
  if (!stored?.since || !deviceTypeTraits(type).cycle) return undefined;
  return stored.state === "running" || stored.state === "finished"
    ? { state: stored.state, since: stored.since }
    : undefined;
}

/**
 * A machine's Running and finished settings as it uses them, for a client:
 * only where it may have a cycle, a type with a rule on a plug that
 * measures with one switch.
 */
export function shownCycleSettings(
  type: string,
  capabilities: readonly { kind: string }[],
  own: Partial<CycleSettings> | null,
  stored: StoredCycle | null,
): DeviceCycleSettings | undefined {
  const rule = deviceTypeTraits(type).cycle;
  if (!rule || !mayRun(capabilities)) return undefined;
  const { startWatts, finishWatts, finishForMs } = cycleRuleOf(
    rule,
    own,
    stored?.standby,
  );
  const learnt =
    stored?.standby !== undefined &&
    finishWatts > rule.finishWatts &&
    (own?.finishWatts === undefined || own.finishWatts >= startWatts);
  return { startWatts, finishWatts, finishForMs, learnt, own: { ...own } };
}

// Whether a device's cycle can be told: one switch, or one light, and a
// meter. A meter that measures several switches together can't say which
// runs.
function mayRun(capabilities: readonly { kind: string }[]) {
  return (
    capabilities.some((each) => each.kind === "power") &&
    capabilities.filter(
      (each) => each.kind === "switch" || each.kind === "light",
    ).length === 1
  );
}

/**
 * Whether a device runs a programme the core can tell: a machine's type,
 * one switch or light, and a meter.
 */
export function runsCycles(device: DeviceInfo) {
  return (
    Boolean(deviceTypeTraits(device.type).cycle) && readingOf(device) !== null
  );
}

/** What a device says for its cycle: whether a switch is on, and what it draws. */
export function readingOf(device: DeviceInfo): CycleReading | null {
  const meter = device.capabilities.find((each) => each.kind === "power");
  if (!meter) return null;
  const controls = device.capabilities.filter(
    (each) => each.kind === "switch" || each.kind === "light",
  );
  if (controls.length !== 1) return null;
  const on = controls[0]!.observed?.on === true;
  const watts =
    device.availability === "offline" ? null : (meter.state?.power ?? null);
  return { on, watts };
}

const watts = z
  .number()
  .min(cycleSettingsRange.watts.min)
  .max(cycleSettingsRange.watts.max);

// A change to a machine's Running and finished settings: each value its
// own, or null for its type's again; a wait in whole minutes.
const settingsChange = z.object({
  id: z.string().min(1).max(64),
  startWatts: watts.nullable().optional(),
  finishWatts: watts.nullable().optional(),
  finishForMs: z
    .number()
    .int()
    .min(cycleSettingsRange.minutes.min * minute)
    .max(cycleSettingsRange.minutes.max * minute)
    .refine((ms) => ms % minute === 0)
    .nullable()
    .optional(),
});

export function createCycles(
  db: CoreDatabase,
  options: {
    devices: {
      get: (id: string) => DeviceInfo | null;
      changing: <T>(id: string, work: () => T) => T;
    };
    record: RecordActivity;
    now?: () => Date;
  },
) {
  const { devices, record } = options;
  const now = options.now ?? (() => new Date());
  const timers = new Map<string, NodeJS.Timeout>();
  const storedIds = new Set<string>();
  let closed = false;

  // What it drew while idle over the last hour, by device, kept only in
  // memory: what it learnt from it is kept with its cycle.
  const idleDraws = new Map<string, IdleDraws>();

  function storedOf(id: string) {
    const row = db
      .select({
        cycle: deviceTable.cycle,
        settings: deviceTable.cycleSettings,
      })
      .from(deviceTable)
      .where(eq(deviceTable.id, id))
      .get();
    return { cycle: row?.cycle ?? null, own: row?.settings ?? null };
  }

  // What it draws while idle, from what it held for minutes while it idled
  // over the last hour: learnt as an idle stretch ends too, as when it
  // starts, but only while it isn't running, and kept as it was until it
  // has held a draw that long.
  function standbyOf(
    id: string,
    cycle: StoredCycle,
    rule: CycleRule,
    reading: CycleReading,
    at: number,
    learnt: number | undefined,
  ) {
    const learning =
      reading.on &&
      reading.watts !== null &&
      cycle.state !== "running" &&
      !cycle.above &&
      reading.watts < rule.startWatts;
    const kept = learnIdlePower(
      idleDraws.get(id) ?? noIdleDraws,
      at,
      learning ? reading.watts! : undefined,
    );
    idleDraws.set(id, kept);
    if (cycle.state === "running") return learnt;
    const held = sustainedIdlePower(kept);
    if (held === undefined) return learnt;
    const rounded = Math.round(held * 2) / 2;
    // Half-watt steps avoid writes for small idle fluctuations. Keep the
    // precision where rounding would stop it finishing at its idle draw.
    return cycleRuleOf(rule, null, rounded).finishWatts > held ? rounded : held;
  }

  function wait(id: string, dueAt: number | null) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    if (dueAt === null || closed) return;
    const timer = setTimeout(
      () => {
        timers.delete(id);
        const device = devices.get(id);
        if (device) look(device);
      },
      Math.max(0, dueAt - now().getTime()),
    );
    timer.unref?.();
    timers.set(id, timer);
  }

  // State changes go on the disk, so a power cut doesn't repeat a finish
  // or its automations. Pending waits and learnt draw need no disk wait.
  function write(
    id: string,
    cycle: StoredCycle | null,
    stored: StoredCycle | null,
  ) {
    devices.changing(id, () => {
      const save = () =>
        db
          .update(deviceTable)
          .set({ cycle })
          .where(eq(deviceTable.id, id))
          .run();
      const before = stored ?? idle;
      const after = cycle ?? idle;
      if (before.state !== after.state || before.since !== after.since) {
        durably(db, save);
      } else {
        save();
      }
      if (cycle) storedIds.add(id);
      else storedIds.delete(id);
    });
  }

  /** Looks at a device's cycle again, as after it said something. */
  function look(device: DeviceInfo): void {
    const rule = deviceTypeTraits(device.type).cycle;
    // Only machines and devices with a stored cycle need a database read.
    if (!rule && !storedIds.has(device.id)) return;
    const reading = readingOf(device);
    if (!reading && !storedIds.has(device.id)) return;
    const { cycle: stored, own } = storedOf(device.id);
    if (!rule || !reading) {
      // No longer a machine whose plug measures: it has no cycle.
      if (stored) write(device.id, null, stored);
      idleDraws.delete(device.id);
      wait(device.id, null);
      return;
    }
    const at = now().getTime();
    const goesBy = cycleRuleOf(rule, own, stored?.standby);
    const next = nextCycle(stored, goesBy, reading, at);
    const standby = standbyOf(
      device.id,
      next.cycle,
      goesBy,
      reading,
      at,
      stored?.standby,
    );
    const cycle: StoredCycle =
      standby === undefined ? next.cycle : { ...next.cycle, standby };
    if (JSON.stringify(cycle) !== JSON.stringify(stored ?? idle)) {
      write(device.id, cycle, stored);
    }
    wait(device.id, next.dueAt);
    if (next.did === "finished") {
      record({
        action: "device.finished",
        outcome: "ok",
        actor: "device",
        subjectId: device.id,
        detail: {
          capability: device.capabilities.find((each) => each.kind === "power")!
            .id,
          capabilityKind: "power",
          startedAt: stored?.since ?? null,
        },
      });
    }
  }

  /**
   * The household's own Running and finished settings for a machine, each
   * in place of its type's, or the type's again where one is null. Its
   * finished line must stay under its running line.
   */
  function setSettings(by: ChangedBy, input: unknown): DeviceInfo {
    const parsed = settingsChange.safeParse(input);
    if (!parsed.success) throw new ActionCallError("invalid_request");
    const { id, ...changes } = parsed.data;
    const device = devices.get(id);
    if (!device) throw new ActionCallError("not_found");
    const rule = deviceTypeTraits(device.type).cycle;
    const meter = device.capabilities.find((each) => each.kind === "power");
    if (!rule || !meter || !mayRun(device.capabilities)) {
      throw new ActionCallError("invalid_request");
    }
    const { cycle: stored, own: before } = storedOf(id);
    const own: Partial<CycleSettings> = { ...before };
    for (const [key, value] of Object.entries(changes) as [
      keyof CycleSettings,
      number | null | undefined,
    ][]) {
      if (value === null) delete own[key];
      else if (value !== undefined) own[key] = value;
    }
    const goesBy = cycleRuleOf(rule, own, stored?.standby);
    // Its own finished line must stay under its running line.
    if (own.finishWatts !== undefined && own.finishWatts >= goesBy.startWatts) {
      throw new ActionCallError("invalid_request");
    }
    const kept = Object.keys(own).length > 0 ? own : null;
    const cycle = resetCycleWaits(
      stored,
      cycleRuleOf(rule, before, stored?.standby),
      goesBy,
    );
    devices.changing(id, () => {
      db.update(deviceTable)
        .set({ cycleSettings: kept, cycle })
        .where(eq(deviceTable.id, id))
        .run();
      record({
        action: "device.update",
        outcome: "ok",
        personId: by.personId,
        clientId: by.clientId,
        subjectId: id,
        // Only to whoever may read what it draws.
        detail: {
          cycleSettings: kept ?? {},
          capability: meter.id,
          capabilityKind: "power",
        },
      });
    });
    // Its new lines may mean it runs, or has finished, now.
    const changed = devices.get(id);
    if (changed) look(changed);
    return devices.get(id) ?? device;
  }

  return {
    look,
    setSettings,

    /** As the core starts: a wait under way when it stopped goes on. */
    start() {
      closed = false;
      storedIds.clear();
      for (const { id } of db
        .select({ id: deviceTable.id })
        .from(deviceTable)
        .where(isNotNull(deviceTable.cycle))
        .all()) {
        storedIds.add(id);
        const device = devices.get(id);
        if (device) look(device);
      }
    },

    close() {
      closed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}

export type Cycles = ReturnType<typeof createCycles>;
