import {
  deviceTypeTraits,
  finishedForMs,
  type DeviceInfo,
} from "@meetsanctum/app-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { activity } from "../src/activity/schema.js";
import { openCoreDatabase } from "../src/database.js";
import { createCycles, nextCycle, readingOf } from "../src/devices/cycles.js";
import { devices as deviceTable } from "../src/devices/schema.js";
import { viewOf } from "../src/devices/views.js";
import { draws, washerHome } from "./cycles-support.js";
import { command, radio } from "./devices-support.js";
import { get, post } from "./support.js";

// A washing machine's cycle from what its plug draws, by its type's rule:
// running once it has drawn over 10 W for a minute, finished once it has
// stayed under 5 W for 5 minutes, Finished for 12 hours.

const minute = 60_000;
const washer = deviceTypeTraits("washing-machine").cycle!;
const t0 = Date.parse("2026-12-08T09:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

describe("a machine's cycle", () => {
  it("runs once it has drawn over its line for long enough, from when it began", () => {
    const first = nextCycle(null, washer, { on: true, watts: 2000 }, t0);
    expect(first).toEqual({
      cycle: { state: "idle", since: null, above: iso(t0) },
      dueAt: t0 + minute,
      did: null,
    });
    const then = nextCycle(
      first.cycle,
      washer,
      { on: true, watts: 1800 },
      t0 + minute,
    );
    expect(then).toEqual({
      cycle: { state: "running", since: iso(t0) },
      dueAt: null,
      did: "started",
    });
  });

  it("doesn't run for a moment's draw", () => {
    const first = nextCycle(null, washer, { on: true, watts: 2000 }, t0);
    const dropped = nextCycle(
      first.cycle,
      washer,
      { on: true, watts: 3 },
      t0 + 30_000,
    );
    expect(dropped).toEqual({
      cycle: { state: "idle", since: null },
      dueAt: null,
      did: null,
    });
  });

  it("finishes once it stays under its line past a soak", () => {
    const running = { state: "running" as const, since: iso(t0) };
    const soak = nextCycle(
      running,
      washer,
      { on: true, watts: 2 },
      t0 + 30 * minute,
    );
    expect(soak.cycle.below).toBe(iso(t0 + 30 * minute));
    expect(soak.dueAt).toBe(t0 + 35 * minute);
    // A soak of 4 minutes, then the drum turns again.
    const again = nextCycle(
      soak.cycle,
      washer,
      { on: true, watts: 400 },
      t0 + 34 * minute,
    );
    expect(again.cycle).toEqual(running);
    const quiet = nextCycle(
      again.cycle,
      washer,
      { on: true, watts: 1 },
      t0 + 50 * minute,
    );
    const done = nextCycle(
      quiet.cycle,
      washer,
      { on: true, watts: 1 },
      t0 + 55 * minute,
    );
    expect(done).toEqual({
      cycle: { state: "finished", since: iso(t0 + 55 * minute) },
      dueAt: t0 + 55 * minute + finishedForMs,
      did: "finished",
    });
  });

  it("says Finished for 12 hours, or until it runs again", () => {
    const finished = { state: "finished" as const, since: iso(t0) };
    expect(
      nextCycle(finished, washer, { on: true, watts: 1 }, t0 + finishedForMs)
        .cycle,
    ).toEqual({ state: "idle", since: null });
    const starting = nextCycle(
      finished,
      washer,
      { on: true, watts: 2000 },
      t0 + 60 * minute,
    );
    expect(starting.cycle).toMatchObject({
      state: "finished",
      above: iso(t0 + 60 * minute),
    });
    expect(
      nextCycle(
        starting.cycle,
        washer,
        { on: true, watts: 2000 },
        t0 + 61 * minute,
      ).cycle,
    ).toEqual({ state: "running", since: iso(t0 + 60 * minute) });
  });

  it("was cut short, not finished, when its plug is turned off while it runs", () => {
    const running = { state: "running" as const, since: iso(t0) };
    expect(
      nextCycle(running, washer, { on: false, watts: 0 }, t0 + 10 * minute),
    ).toEqual({
      cycle: { state: "idle", since: null },
      dueAt: null,
      did: null,
    });
    // What had finished still has, while the plug is off.
    const finished = { state: "finished" as const, since: iso(t0) };
    expect(
      nextCycle(finished, washer, { on: false, watts: 0 }, t0 + minute).cycle,
    ).toEqual(finished);
  });

  it("preserves a start's wait without a timer while power is unknown", () => {
    const cycle = { state: "idle" as const, since: null, above: iso(t0) };
    for (const elapsed of [30_000, 20 * minute]) {
      expect(
        nextCycle(cycle, washer, { on: true, watts: null }, t0 + elapsed),
      ).toEqual({ cycle, dueAt: null, did: null });
    }
    expect(
      nextCycle(cycle, washer, { on: true, watts: 2000 }, t0 + 20 * minute).did,
    ).toBe("started");
  });

  it("goes on through a short dropout while it runs, and its quiet wait too", () => {
    const quiet = {
      state: "running" as const,
      since: iso(t0),
      below: iso(t0 + 30 * minute),
    };
    const offline = nextCycle(
      quiet,
      washer,
      { on: true, watts: null },
      t0 + 31 * minute,
    );
    expect(offline).toEqual({
      cycle: { ...quiet, unknown: iso(t0 + 31 * minute) },
      dueAt: null,
      did: null,
    });
    // Still unknown: since when stays.
    expect(
      nextCycle(
        offline.cycle,
        washer,
        { on: true, watts: null },
        t0 + 40 * minute,
      ).cycle,
    ).toEqual(offline.cycle);
    expect(
      nextCycle(
        offline.cycle,
        washer,
        { on: true, watts: 1 },
        t0 + 36 * minute,
      ),
    ).toEqual({
      cycle: { state: "finished", since: iso(t0 + 36 * minute) },
      dueAt: t0 + 36 * minute + finishedForMs,
      did: "finished",
    });
    // Back mid-programme after 14 minutes, it runs on from when it began.
    expect(
      nextCycle(
        offline.cycle,
        washer,
        { on: true, watts: 400 },
        t0 + 45 * minute,
      ),
    ).toEqual({
      cycle: { state: "running", since: iso(t0) },
      dueAt: null,
      did: null,
    });
  });

  it("was cut short, not finished, when it comes back quiet after a long silence", () => {
    const running = { state: "running" as const, since: iso(t0) };
    const offline = nextCycle(
      running,
      washer,
      { on: true, watts: null },
      t0 + 10 * minute,
    ).cycle;
    // Days later, its plug answers with what it draws while idle.
    expect(
      nextCycle(
        offline,
        washer,
        { on: true, watts: 1 },
        t0 + 3 * 24 * 60 * minute,
      ),
    ).toEqual({
      cycle: { state: "idle", since: null },
      dueAt: null,
      did: null,
    });
    // Still drawing after a long silence, it still runs.
    expect(
      nextCycle(offline, washer, { on: true, watts: 400 }, t0 + 60 * minute)
        .cycle,
    ).toEqual(running);
    // A wait of its own longer than a quarter of an hour is a pause it makes.
    const ownWait = { ...washer, finishForMs: 60 * minute };
    expect(
      nextCycle(offline, ownWait, { on: true, watts: 1 }, t0 + 50 * minute),
    ).toMatchObject({
      cycle: { state: "running", below: iso(t0 + 50 * minute) },
      did: null,
    });
  });

  it("expires Finished even while power is unknown and another start is pending", () => {
    const cycle = {
      state: "finished" as const,
      since: iso(t0),
      above: iso(t0),
    };
    expect(
      nextCycle(cycle, washer, { on: true, watts: null }, t0 + 20 * minute),
    ).toEqual({ cycle, dueAt: t0 + finishedForMs, did: null });
    expect(
      nextCycle(cycle, washer, { on: true, watts: null }, t0 + finishedForMs),
    ).toEqual({
      cycle: { state: "idle", since: null },
      dueAt: null,
      did: null,
    });
  });

  it("has a dryer run only over more, and a dishwasher wait out its drying", () => {
    const dryer = deviceTypeTraits("dryer").cycle!;
    expect(nextCycle(null, dryer, { on: true, watts: 30 }, t0).cycle).toEqual({
      state: "idle",
      since: null,
    });
    const dishwasher = deviceTypeTraits("dishwasher").cycle!;
    const running = { state: "running" as const, since: iso(t0) };
    const drying = nextCycle(running, dishwasher, { on: true, watts: 1 }, t0);
    expect(drying.dueAt).toBe(t0 + 20 * minute);
    expect(deviceTypeTraits("fan").cycle).toBeNull();
  });
});

it.each(["switch", "light"])(
  "uses the reported %s state while a command is pending",
  (kind) => {
    const device = {
      availability: "online",
      capabilities: [
        {
          id: "power",
          kind,
          state: { on: false },
          observed: { on: true },
          desired: { on: false },
          sync: "pending",
        },
        { id: "meter", kind: "power", state: { power: 1 } },
      ],
    } as unknown as DeviceInfo;
    expect(readingOf(device)).toEqual({ on: true, watts: 1 });
    expect(readingOf({ ...device, availability: "offline" })).toEqual({
      on: true,
      watts: null,
    });
    device.capabilities[0]!.observed = { on: false };
    device.capabilities[0]!.state = { on: true };
    expect(readingOf(device)).toEqual({ on: false, watts: 1 });
  },
);

it.each([
  ["switch", "switch"],
  ["switch", "light"],
  ["light", "light"],
])("has no cycle reading for %s and %s sharing a meter", (first, second) => {
  const device = {
    availability: "online",
    capabilities: [
      { id: "first", kind: first, observed: { on: true } },
      { id: "second", kind: second, observed: { on: false } },
      { id: "meter", kind: "power", state: { power: 2000 } },
    ],
  } as unknown as DeviceInfo;
  expect(readingOf(device)).toBeNull();
});

it("tells a washer's cycle to every client, and logs that it finished", async () => {
  const { core, maya, id } = await washerHome();
  const cycleOf = async () =>
    (
      (await get(core, "/api/devices", { token: maya.token })).json() as {
        id: string;
        cycle?: unknown;
      }[]
    ).find((each) => each.id === id)!.cycle;
  const started = core.now().getTime();
  await draws(2000);
  core.advance(minute);
  await draws(2100);
  expect(await cycleOf()).toEqual({
    state: "running",
    since: new Date(started).toISOString(),
  });

  core.advance(40 * minute);
  await draws(2);
  for (let each = 1; each <= 5; each++) {
    core.advance(minute);
    await draws(2 + each / 10);
  }
  const finishedAt = core.now().toISOString();
  expect(await cycleOf()).toEqual({ state: "finished", since: finishedAt });
  const entries = core.db
    .select()
    .from(activity)
    .all()
    .filter((entry) => entry.action === "device.finished");
  expect(entries).toEqual([
    expect.objectContaining({
      subjectId: id,
      actor: "device",
      detail: {
        capability: "meter",
        capabilityKind: "power",
        startedAt: new Date(started).toISOString(),
      },
    }),
  ]);
  const activityFor = (capabilities: Record<string, "switch" | "power">) =>
    core.activity
      .page({
        forAgents: true,
        subjectId: id,
        deviceCapabilities: { [id]: capabilities },
        limit: 100,
      })
      .entries.filter((entry) => entry.action === "device.finished");
  expect(activityFor({ power: "switch" })).toEqual([]);
  expect(activityFor({ power: "switch", meter: "power" })).toEqual(entries);
  expect(activityFor({ power: "switch", meter: "switch" })).toEqual([]);
});

it("advances Running, Finished and its expiry by timers without further reports", async () => {
  const { core, id } = await washerHome();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const advance = async (ms: number) => {
      core.advance(ms);
      await vi.advanceTimersByTimeAsync(ms);
    };
    const finished = () =>
      core.db
        .select()
        .from(activity)
        .all()
        .filter((entry) => entry.action === "device.finished");
    const started = core.now().toISOString();
    await draws(2000);
    expect(core.devices.get(id)!.cycle).toBeUndefined();
    await advance(minute - 1);
    expect(core.devices.get(id)!.cycle).toBeUndefined();
    await advance(1);
    expect(core.devices.get(id)!.cycle).toEqual({
      state: "running",
      since: started,
    });

    await draws(1);
    await advance(5 * minute - 1);
    expect(core.devices.get(id)!.cycle?.state).toBe("running");
    expect(finished()).toEqual([]);
    await advance(1);
    expect(core.devices.get(id)!.cycle).toEqual({
      state: "finished",
      since: core.now().toISOString(),
    });
    expect(finished()).toHaveLength(1);
    expect(finished()[0]!.detail?.startedAt).toBe(started);
    await advance(finishedForMs - 1);
    expect(core.devices.get(id)!.cycle?.state).toBe("finished");
    await advance(1);
    expect(core.devices.get(id)!.cycle).toBeUndefined();
    expect(finished()).toHaveLength(1);
  } finally {
    core.cycles.close();
    vi.useRealTimers();
  }
});

it("keeps the running cycle and its quiet wait when an off command fails", async () => {
  const { core, maya, id } = await washerHome();
  const started = core.now().toISOString();
  await draws(2000);
  core.advance(minute);
  await draws(2100);
  core.advance(30 * minute);
  await draws(1);
  const delivery = vi
    .spyOn(radio, "carryOut")
    .mockRejectedValueOnce(new Error("unavailable"));
  try {
    const response = await command(core, maya.token, id, "power", {
      on: false,
    });
    expect(delivery).toHaveBeenCalledOnce();
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
    expect(core.devices.get(id)!.cycle).toEqual({
      state: "running",
      since: started,
    });
    core.advance(5 * minute);
    await draws(1);
    expect(core.devices.get(id)!.cycle?.state).toBe("finished");
    expect(
      core.db
        .select()
        .from(activity)
        .all()
        .find((entry) => entry.action === "device.finished")!.detail?.startedAt,
    ).toBe(started);
  } finally {
    delivery.mockRestore();
  }
});

it("finishes after a quiet wait it began before the core started again", async () => {
  const { core, maya, id } = await washerHome();
  await draws(2000);
  core.advance(minute);
  await draws(2100);
  core.advance(30 * minute);
  await draws(1);
  // Nothing more comes from the plug; the core starts again past the wait.
  core.advance(6 * minute);
  core.cycles.close();
  core.cycles.start();
  const device = (
    (await get(core, "/api/devices", { token: maya.token })).json() as {
      id: string;
      cycle?: unknown;
    }[]
  ).find((each) => each.id === id)!;
  expect(device.cycle).toEqual({
    state: "finished",
    since: core.now().toISOString(),
  });
});

it("has no cycle for a plug that isn't shown as a machine, nor after it isn't", async () => {
  const { core, maya, id } = await washerHome();
  await draws(2000);
  core.advance(minute);
  await draws(2100);
  await post(
    core,
    "/api/devices/update",
    { id, shownAs: null },
    {
      token: maya.token,
    },
  );
  await draws(2200);
  const device = (
    (await get(core, "/api/devices", { token: maya.token })).json() as {
      id: string;
      cycle?: unknown;
    }[]
  ).find((each) => each.id === id)!;
  expect(device.cycle).toBeUndefined();
});

it("skips cycle reads for ordinary metered plugs and clears a stored cycle at startup", async () => {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-device-cycles-"));
  const { db, close } = openCoreDatabase(folder);
  onTestFinished(async () => {
    close();
    await rm(folder, { recursive: true, force: true });
  });
  const id = "washer";
  db.insert(deviceTable)
    .values({
      id,
      driver: "sanctum.example",
      key: id,
      driverName: "Washer plug",
      availability: "online",
      createdAt: new Date(t0),
      updatedAt: new Date(t0),
    })
    .run();
  const plug: DeviceInfo = {
    id,
    type: "plug",
    availability: "online",
    capabilities: [
      { id: "power", kind: "switch", observed: { on: true } },
      { id: "meter", kind: "power", state: { power: 2000 } },
    ],
  } as unknown as DeviceInfo;
  const cycles = createCycles(db, {
    devices: { get: () => plug, changing: (_id, work) => work() },
    record: vi.fn(),
    now: () => new Date(t0),
  });
  onTestFinished(() => cycles.close());
  cycles.start();
  const stored = () =>
    db.select({ cycle: deviceTable.cycle }).from(deviceTable).get()!.cycle;
  const reads = vi.spyOn(db, "select");
  try {
    cycles.look(plug);
    expect(reads).not.toHaveBeenCalled();
  } finally {
    reads.mockRestore();
  }

  plug.type = "washing-machine";
  cycles.look(plug);
  expect(stored()).toEqual({ state: "idle", since: null, above: iso(t0) });
  plug.type = "plug";
  cycles.look(plug);
  expect(stored()).toBeNull();
  const afterClearing = vi.spyOn(db, "select");
  try {
    cycles.look(plug);
    cycles.look(plug);
    expect(afterClearing).not.toHaveBeenCalled();
  } finally {
    afterClearing.mockRestore();
  }
  cycles.close();
  db.update(deviceTable)
    .set({ cycle: { state: "running", since: iso(t0) } })
    .run();
  cycles.start();
  expect(stored()).toBeNull();
});

it("shows a cycle only to a view that may see what the plug draws", () => {
  const device = {
    id: "washer",
    driver: "sanctum.example",
    cycle: { state: "running" as const, since: iso(t0) },
    capabilities: [
      { id: "power", kind: "switch" },
      { id: "meter", kind: "power" },
    ],
  } as unknown as Parameters<typeof viewOf>[0];
  expect(viewOf(device, { kinds: new Set(["switch"]) })?.cycle).toBeUndefined();
  expect(
    viewOf(device, { kinds: new Set(["switch", "power"]) })?.cycle,
  ).toEqual(device.cycle);
  expect(viewOf(device)?.cycle).toEqual(device.cycle);
});
