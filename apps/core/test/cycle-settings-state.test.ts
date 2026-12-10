import type {
  CycleSettings,
  DeviceInfo,
  DeviceType,
} from "@meetsanctum/app-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";

import { openCoreDatabase } from "../src/database.js";
import {
  createCycles,
  shownCycle,
  shownCycleSettings,
} from "../src/devices/cycles.js";
import { devices as deviceTable } from "../src/devices/schema.js";
import { createEventBus } from "../src/event-bus.js";

const minute = 60_000;

async function machine() {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-cycle-settings-"));
  const { db, close } = openCoreDatabase(folder);
  let at = Date.parse("2026-12-08T09:00:00Z");
  let type: DeviceType = "washing-machine";
  let power: number | null = null;
  const id = "machine";
  db.insert(deviceTable)
    .values({
      id,
      driver: "sanctum.example",
      key: id,
      driverName: "Machine plug",
      availability: "online",
      createdAt: new Date(at),
      updatedAt: new Date(at),
    })
    .run();
  const stored = () => db.select().from(deviceTable).get()!;
  const get = (): DeviceInfo => {
    const row = stored();
    const capabilities = [
      { id: "switch", kind: "switch", observed: { on: true } },
      { id: "meter", kind: "power", state: { power } },
    ] as unknown as DeviceInfo["capabilities"];
    return {
      id,
      type,
      availability: "online",
      capabilities,
      cycle: shownCycle(row.cycle, type),
      cycleSettings: shownCycleSettings(
        type,
        capabilities,
        row.cycleSettings,
        row.cycle,
      ),
    } as DeviceInfo;
  };
  const log = vi.fn();
  const bus = createEventBus({ log });
  const record = vi.fn();
  const changing = vi.fn();
  const cycles = createCycles(db, {
    devices: {
      get,
      changing: (_id, work) => {
        changing();
        const before = get();
        const result = work();
        const after = get();
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          bus.publish({ name: "device.changed", id, before, after });
        }
        return result;
      },
    },
    record,
    now: () => new Date(at),
  });
  bus.setFollowers([
    [
      "cycles",
      {
        "device.changed": ({ after }) => {
          if (after) cycles.look(after);
        },
      },
    ],
  ]);
  cycles.start();
  onTestFinished(async () => {
    cycles.close();
    bus.close();
    close();
    await rm(folder, { recursive: true, force: true });
    expect(log).not.toHaveBeenCalled();
  });
  return {
    get,
    record,
    stored,
    changing,
    advance(ms: number) {
      at += ms;
    },
    draws(watts: number) {
      power = watts;
      cycles.look(get());
    },
    showAs(next: DeviceType) {
      type = next;
      cycles.look(get());
    },
    set(change: Partial<{ [K in keyof CycleSettings]: number | null }>) {
      return cycles.setSettings({ clientId: "tablet" }, { id, ...change });
    },
  };
}

it("keeps a finished line a new type's running line no longer clears, but doesn't go by it", async () => {
  const home = await machine();
  home.showAs("dryer");
  home.set({ finishWatts: 40, finishForMs: 10 * minute });
  home.showAs("washing-machine");
  expect(home.get().cycleSettings).toEqual({
    startWatts: 10,
    finishWatts: 5,
    finishForMs: 10 * minute,
    learnt: false,
    own: { finishWatts: 40, finishForMs: 10 * minute },
  });
  home.draws(20);
  home.advance(minute);
  home.draws(20.1);
  home.advance(11 * minute);
  home.draws(20.2);
  expect(home.get().cycle?.state).toBe("running");
  // Shown as a dryer again, its own line is gone by once more.
  home.showAs("dryer");
  expect(home.get().cycleSettings?.finishWatts).toBe(40);
});

it("starts the running wait anew when its power line changes", async () => {
  const home = await machine();
  home.draws(15);
  home.advance(30_000);
  home.draws(25);
  home.set({ startWatts: 20 });
  home.advance(30_000);
  home.draws(26);
  expect(home.get().cycle).toBeUndefined();
  home.advance(30_000);
  home.draws(27);
  expect(home.get().cycle?.state).toBe("running");
});

it("starts the finished wait anew when its power line changes", async () => {
  const home = await machine();
  home.draws(2000);
  home.advance(minute);
  home.draws(2100);
  home.draws(4);
  home.advance(4 * minute);
  home.draws(2);
  home.set({ finishWatts: 3 });
  home.advance(minute);
  home.draws(2.1);
  expect(home.get().cycle?.state).toBe("running");
  home.advance(4 * minute);
  home.draws(2.2);
  expect(home.get().cycle?.state).toBe("finished");
});

it("finishes above a fractional idle draw close to its running line", async () => {
  const home = await machine();
  home.draws(9.8);
  home.advance(5 * minute);
  home.draws(9.8);
  const finish = home.get().cycleSettings!.finishWatts;
  expect(finish).toBeGreaterThan(9.8);
  expect(finish).toBeLessThan(10);
  home.draws(2000);
  home.advance(minute);
  home.draws(2100);
  home.draws(9.8);
  home.advance(5 * minute);
  home.draws(9.7);
  expect(home.get().cycle?.state).toBe("finished");
});

it("stores idle draw in half-watt steps without rewriting each small increase", async () => {
  const home = await machine();
  home.draws(0.4);
  home.advance(5 * minute);
  home.draws(0.4);
  expect(home.stored().cycle?.standby).toBe(0.5);
  home.changing.mockClear();
  for (const watts of [0.45, 0.5, 0.6, 0.7]) {
    home.draws(watts);
    home.advance(5 * minute);
  }
  home.draws(0.7);
  expect(home.changing).not.toHaveBeenCalled();
  home.draws(0.8);
  home.advance(6 * minute);
  home.draws(0.8);
  expect(home.stored().cycle?.standby).toBe(1);
  expect(home.changing).toHaveBeenCalledTimes(1);
});

it("keeps a higher held idle draw until it leaves the learning hour", async () => {
  const home = await machine();
  home.draws(6);
  home.advance(30 * minute);
  home.draws(1);
  expect(home.get().cycleSettings!.finishWatts).toBe(9);
  home.advance(30 * minute);
  home.draws(1.1);
  expect(home.get().cycleSettings!.finishWatts).toBe(9);
  home.advance(30 * minute);
  home.draws(1.1);
  expect(home.get().cycleSettings!.finishWatts).toBe(5);
});

it("doesn't learn a moment's higher draw as it starts", async () => {
  const home = await machine();
  home.draws(1);
  home.advance(30 * minute);
  home.draws(1.1);
  expect(home.get().cycleSettings!.finishWatts).toBe(5);
  // 8 W once as its door locks, then its pump.
  home.draws(8);
  home.advance(20_000);
  home.draws(2000);
  home.advance(minute);
  home.draws(2100);
  expect(home.get().cycle?.state).toBe("running");
  expect(home.get().cycleSettings!.finishWatts).toBe(5);
  // A soak at 6 to 8 W is a pause, not its end.
  home.advance(30 * minute);
  home.draws(7);
  home.advance(6 * minute);
  home.draws(6.5);
  expect(home.get().cycle?.state).toBe("running");
  expect(home.record).not.toHaveBeenCalledWith(
    expect.objectContaining({ action: "device.finished" }),
  );
});

it("learns from a draw held while idle, ended by its start", async () => {
  const home = await machine();
  // Its display's 6 W, reported once, then its pump half an hour later.
  home.draws(6);
  home.advance(30 * minute);
  home.draws(2000);
  expect(home.get().cycleSettings!.finishWatts).toBe(9);
  home.advance(minute);
  home.draws(2100);
  home.advance(40 * minute);
  home.draws(6);
  home.advance(5 * minute);
  home.draws(6.2);
  expect(home.get().cycle?.state).toBe("finished");
});

it("finishes immediately and records once when an active wait is shortened", async () => {
  const home = await machine();
  home.set({ finishForMs: 10 * minute });
  home.draws(2000);
  home.advance(minute);
  home.draws(2100);
  home.draws(2);
  home.advance(6 * minute);
  home.draws(2.1);
  expect(home.get().cycle?.state).toBe("running");
  expect(home.set({ finishForMs: 5 * minute }).cycle?.state).toBe("finished");
  home.advance(5 * minute);
  home.draws(2.2);
  expect(
    home.record.mock.calls.filter(
      ([entry]) => entry.action === "device.finished",
    ),
  ).toHaveLength(1);
});
