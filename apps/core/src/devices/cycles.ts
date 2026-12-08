import {
  deviceTypeTraits,
  finishedForMs,
  type CycleRule,
  type DeviceCycle,
  type DeviceInfo,
} from "@meetsanctum/app-sdk";
import { eq, isNotNull } from "drizzle-orm";

import type { RecordActivity } from "../activity/activity.js";
import type { CoreDatabase } from "../database.js";
import { devices as deviceTable, type StoredCycle } from "./schema.js";

// A washing machine's, a dryer's or a dishwasher's cycle, from what its plug
// draws, by its type's rule (device-types.ts): it runs once it has drawn
// over its running line for long enough, and it has finished once it has
// stayed under its finished line for longer than its programmes pause. It
// says Finished for 12 hours, or until it runs again. Turned off while it
// runs, it was cut short, not finished. Every client and the activity log
// read the one answer the core keeps on the device, which a restart
// neither loses nor repeats: a wait under way when it stopped goes on.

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
  } else if (reading.watts !== null) {
    const { watts } = reading;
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

  function storedOf(id: string) {
    return (
      db
        .select({ cycle: deviceTable.cycle })
        .from(deviceTable)
        .where(eq(deviceTable.id, id))
        .get()?.cycle ?? null
    );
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

  function write(id: string, cycle: StoredCycle | null) {
    devices.changing(id, () => {
      db.update(deviceTable).set({ cycle }).where(eq(deviceTable.id, id)).run();
      if (cycle) storedIds.add(id);
      else storedIds.delete(id);
    });
  }

  /** Looks at a device's cycle again, as after it said something. */
  function look(device: DeviceInfo) {
    const rule = deviceTypeTraits(device.type).cycle;
    // Only machines and devices with a stored cycle need a database read.
    if (!rule && !storedIds.has(device.id)) return;
    const reading = readingOf(device);
    if (!reading && !storedIds.has(device.id)) return;
    const stored = storedOf(device.id);
    if (!rule || !reading) {
      // No longer a machine whose plug measures: it has no cycle.
      if (stored) write(device.id, null);
      wait(device.id, null);
      return;
    }
    const next = nextCycle(stored, rule, reading, now().getTime());
    if (JSON.stringify(next.cycle) !== JSON.stringify(stored ?? idle)) {
      write(device.id, next.cycle);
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

  return {
    look,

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
