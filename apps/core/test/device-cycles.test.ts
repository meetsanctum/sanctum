import { deviceTypeTraits, finishedForMs } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { activity } from "../src/activity/schema.js";
import { nextCycle } from "../src/devices/cycles.js";
import { viewOf } from "../src/devices/views.js";
import { lampsCore, radio, settled } from "./devices-support.js";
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

  it("waits on, as it was, while what it draws isn't known", () => {
    const running = {
      state: "running" as const,
      since: iso(t0),
      below: iso(t0 + 10 * minute),
    };
    expect(
      nextCycle(running, washer, { on: true, watts: null }, t0 + 12 * minute),
    ).toEqual({ cycle: running, dueAt: t0 + 15 * minute, did: null });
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

// A washer: the core's test plug that measures, shown as a washing machine.
async function washerHome() {
  const home = await lampsCore();
  await radio.add("meter-1", "power", "Washer plug");
  await settled();
  const devices = (
    await get(home.core, "/api/devices", { token: home.maya.token })
  ).json() as { id: string; driverName: string }[];
  const { id } = devices.find((each) => each.driverName === "Washer plug")!;
  await post(
    home.core,
    "/api/devices/update",
    { id, shownAs: "washing-machine" },
    { token: home.maya.token },
  );
  return { ...home, id };
}

async function draws(watts: number, on = true) {
  await radio.press("meter-1", { on, power: watts, energy: 12.5 });
  await settled();
}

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
      detail: { startedAt: new Date(started).toISOString() },
    }),
  ]);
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
