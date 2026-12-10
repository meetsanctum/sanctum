import { deviceTypeTraits } from "@meetsanctum/app-sdk";
import { eq } from "drizzle-orm";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { createActivity } from "../src/activity/activity.js";
import { openCoreDatabase } from "../src/database.js";
import { createDeviceLog } from "../src/devices/activity.js";
import { createCommandTracking } from "../src/devices/commands.js";
import { cycleRuleOf, nextCycle } from "../src/devices/cycles.js";
import { createDriverReports } from "../src/devices/driver-reports.js";
import { powerWindowMs } from "../src/devices/power-pacing.js";
import { createDeviceReads } from "../src/devices/reads.js";
import { deviceCapabilities, devices } from "../src/devices/schema.js";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function meterReports() {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-reports-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const { db, close } = openCoreDatabase(folder);
  onTestFinished(close);
  let at = Date.parse("2026-12-01T12:00:00Z");
  const now = () => new Date(at);
  const activity = createActivity(db, { now });
  const reads = createDeviceReads(db);
  const commands = createCommandTracking({
    confirmMs: 6000,
    read: reads.capability,
    write: (_device, _capability, state) => state,
    now,
  });
  onTestFinished(() => commands.close());
  const reports = createDriverReports(db, {
    record: activity.for("devices"),
    deviceLog: createDeviceLog({ activity, confirmMs: 6000 }),
    commands,
    reads,
    capabilityRow: reads.capability,
    changing: (_id, work) => work(),
    rename: () => {},
    now,
  });
  onTestFinished(() => reports.close());
  const { id } = reports.register("sanctum.example", {
    key: "plug",
    name: "Washer plug",
    type: "plug",
    shownAs: "washing-machine",
    capabilities: [
      { id: "power", kind: "switch" },
      { id: "meter", kind: "power", features: { energy: true } },
    ],
  });
  const draws = (power: number) =>
    reports.report("sanctum.example", {
      key: "plug",
      availability: "online",
      states: { meter: { power, energy: 1 } },
    });
  const advance = (ms: number) => {
    at += ms;
    vi.advanceTimersByTime(ms);
  };
  const watts = () => reads.capability(id, "meter")!.observed!.power as number;
  return { db, id, draws, advance, watts, now, reports, reads };
}

it.each([
  { states: { power: { on: true } } },
  { battery: 80 },
  { batteryLow: true },
  { availability: "unknown" },
])("updates last seen when a held report also changes %j", async (change) => {
  const { id, draws, advance, watts, now, reports, reads } =
    await meterReports();
  reports.report("sanctum.example", {
    key: "plug",
    states: { power: { on: false } },
    battery: 90,
    batteryLow: false,
  });
  draws(1000);
  const seen = reads.device(id)!.lastSeenAt;
  advance(1000);
  reports.report("sanctum.example", {
    key: "plug",
    availability: "online",
    battery: 90,
    batteryLow: false,
    ...change,
    states: {
      power: { on: false },
      ...change.states,
      meter: { power: 1005, energy: 1 },
    },
  });
  expect(watts()).toBe(1000);
  expect(reads.device(id)!.lastSeenAt).toEqual(now());
  expect(reads.device(id)!.lastSeenAt).not.toEqual(seen);
});

it("keeps last seen when a held report repeats everything else", async () => {
  const { id, draws, advance, watts, reports, reads } = await meterReports();
  reports.report("sanctum.example", {
    key: "plug",
    states: { power: { on: true } },
    battery: 90,
    batteryLow: false,
  });
  draws(1000);
  const seen = reads.device(id)!.lastSeenAt;
  advance(1000);
  reports.report("sanctum.example", {
    key: "plug",
    availability: "online",
    states: { power: { on: true }, meter: { power: 1005, energy: 1 } },
    battery: 90,
    batteryLow: false,
  });
  expect(watts()).toBe(1000);
  expect(reads.device(id)!.lastSeenAt).toEqual(seen);
});

it.each([
  { own: null, standby: undefined },
  { own: { startWatts: 20, finishWatts: 8 }, standby: undefined },
  { own: null, standby: 4 },
])("passes cycle crossings immediately with %j", async ({ own, standby }) => {
  const { db, id, draws, advance, watts, now } = await meterReports();
  const rule = cycleRuleOf(
    deviceTypeTraits("washing-machine").cycle!,
    own,
    standby,
  );
  db.update(devices)
    .set({
      cycleSettings: own,
      cycle: { state: "running", since: now().toISOString(), standby },
    })
    .where(eq(devices.id, id))
    .run();
  const below = now().toISOString();
  draws(rule.finishWatts - 0.2);
  advance(rule.finishForMs - 10_000);
  draws(rule.finishWatts - 0.2);
  advance(9000);
  draws(rule.finishWatts);
  expect(watts()).toBe(rule.finishWatts);
  advance(1000);
  expect(
    nextCycle(
      { state: "running", since: below, below },
      rule,
      { on: true, watts: watts() },
      now().getTime(),
    ).did,
  ).toBeNull();

  // Starting is strict too: touching the line cancels the pending start.
  draws(rule.startWatts + 0.2);
  const above = now().toISOString();
  advance(rule.startForMs - 10_000);
  draws(rule.startWatts + 0.2);
  advance(9000);
  draws(rule.startWatts);
  expect(watts()).toBe(rule.startWatts);
  advance(1000);
  expect(
    nextCycle(
      { state: "idle", since: null, above },
      rule,
      { on: true, watts: watts() },
      now().getTime(),
    ).did,
  ).toBeNull();
});

it("reports a transaction failure when a delayed reading goes on", async () => {
  const { db, draws, advance, watts } = await meterReports();
  draws(1000);
  advance(1000);
  draws(1005);
  const error = new Error("The database write failed");
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(db, "transaction").mockImplementationOnce(() => {
    throw error;
  });
  advance(powerWindowMs - 1000);
  expect(logged).toHaveBeenCalledExactlyOnceWith(
    "Couldn't apply a held power reading.",
    error,
  );
  expect(watts()).toBe(1000);
});

it.each(["device", "meter"])(
  "ignores a delayed reading after the %s is removed",
  async (removed) => {
    const { db, id, draws, advance } = await meterReports();
    draws(1000);
    advance(1000);
    draws(1005);
    if (removed === "device")
      db.delete(devices).where(eq(devices.id, id)).run();
    else
      db.delete(deviceCapabilities)
        .where(eq(deviceCapabilities.deviceId, id))
        .run();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    advance(powerWindowMs - 1000);
    expect(logged).not.toHaveBeenCalled();
  },
);
