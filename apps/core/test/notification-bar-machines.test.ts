import type {
  DeviceCycle,
  DeviceInfo,
  NotificationBarItem,
} from "@meetsanctum/app-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNotificationBar } from "../src/notification-bar/notification-bar.js";
import { draws, washerHome } from "./cycles-support.js";
import { get, post } from "./support.js";

// A washing machine, a dryer or a dishwasher on the notification bar: while
// it runs, then Finished for 5 minutes or until someone opens it from the
// bar, among what plays by when each started or finished.

const minute = 60_000;

function machine(
  id: string,
  cycle: DeviceCycle | undefined,
  options: {
    on?: boolean;
    roomId?: string | null;
    availability?: DeviceInfo["availability"];
  } = {},
): DeviceInfo {
  const on = options.on ?? true;
  return {
    id,
    name: id,
    type: "washing-machine",
    driver: "sanctum.example",
    roomId: options.roomId === undefined ? "bathroom" : options.roomId,
    availability: options.availability ?? "online",
    ...(cycle && { cycle }),
    capabilities: [
      { id: "switch", kind: "switch", state: { on }, observed: { on } },
      { id: "power", kind: "power", state: { power: on ? 400 : 0 } },
    ],
  } as unknown as DeviceInfo;
}

function player(id: string, roomId = "living"): DeviceInfo {
  const state = { activity: "playing" };
  return {
    id,
    name: id,
    driver: "sanctum.example",
    roomId,
    availability: "online",
    capabilities: [
      {
        id: "media",
        kind: "media",
        features: { power: true, playback: [], volume: "level", mute: false },
        state,
        observed: state,
        desired: null,
        sync: "synced",
        changedAt: null,
      },
    ],
  } as unknown as DeviceInfo;
}

const running = (since: string): DeviceCycle => ({ state: "running", since });
const finished = (since: string): DeviceCycle => ({
  state: "finished",
  since,
});
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function home(devices: DeviceInfo[] = []) {
  const sent: NotificationBarItem[][] = [];
  const bar = createNotificationBar({
    devices: { list: () => devices },
    apps: { runStates: () => [], whenInstalled: () => Promise.resolve() },
    publish: (items) => sent.push(items),
    now: () => new Date(),
  });
  return {
    bar,
    sent,
    change(after: DeviceInfo | null, id = after?.id ?? "") {
      const before = devices.find((each) => each.id === id) ?? null;
      devices = [
        ...devices.filter((each) => each.id !== id),
        ...(after ? [after] : []),
      ];
      bar.deviceChanged({ id, before, after });
    },
  };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-09T10:00:00Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a machine on the notification bar", () => {
  it("is an item while it runs, in its room, from when it started", async () => {
    const { bar, change } = home();
    await bar.start();
    const since = ago(42 * minute);
    change(machine("washer", running(since)));
    await settle();

    expect(bar.items()).toEqual([
      {
        kind: "machine",
        id: "machine:washer",
        device: "washer",
        room: "bathroom",
        state: "running",
        since,
      },
    ]);
  });

  it("stands among what plays by when each started or finished", async () => {
    const { bar, change } = home();
    await bar.start();
    change(machine("washer", running(ago(42 * minute))));
    change(player("kitchen"));
    await settle();
    expect(bar.items().map(({ id }) => id)).toEqual([
      "player:kitchen:media",
      "machine:washer",
    ]);

    await vi.advanceTimersByTimeAsync(minute);
    change(machine("washer", finished(ago(0))));
    await settle();
    expect(bar.items().map(({ id }) => id)).toEqual([
      "machine:washer",
      "player:kitchen:media",
    ]);
  });

  it("says Finished for 5 minutes, then goes", async () => {
    const { bar, change, sent } = home();
    await bar.start();
    change(machine("washer", finished(ago(0))));
    await settle();
    expect(bar.items()).toMatchObject([
      { id: "machine:washer", state: "finished" },
    ]);

    await vi.advanceTimersByTimeAsync(5 * minute - 1);
    expect(bar.items()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(bar.items()).toEqual([]);
    expect(sent.at(-1)).toEqual([]);
  });

  it("keeps what is left of a Finished from before the core started", async () => {
    const { bar } = home([machine("washer", finished(ago(3 * minute)))]);
    await bar.start();
    await settle();
    expect(bar.items()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(2 * minute);
    expect(bar.items()).toEqual([]);
  });

  it("leaves every screen once someone opens it from the bar", async () => {
    const { bar, change, sent } = home();
    await bar.start();
    change(machine("washer", finished(ago(0))));
    await settle();

    expect(bar.seen("machine:washer")).toBe(true);
    await settle();
    expect(bar.items()).toEqual([]);
    expect(sent.at(-1)).toEqual([]);

    // Its next cycle shows again, and so does the Finished after it.
    await vi.advanceTimersByTimeAsync(10 * minute);
    change(machine("washer", running(ago(0))));
    await settle();
    expect(bar.items()).toMatchObject([{ state: "running" }]);
    await vi.advanceTimersByTimeAsync(60 * minute);
    change(machine("washer", finished(ago(0))));
    await settle();
    expect(bar.items()).toMatchObject([{ state: "finished" }]);
  });

  it.each([{ availability: "offline" as const }, { on: false }])(
    "keeps Finished dismissed while its plug is unavailable: %j",
    async (options) => {
      const { bar, change, sent } = home();
      await bar.start();
      const cycle = finished(ago(0));
      change(machine("washer", cycle));
      await settle();
      bar.seen("machine:washer");
      await settle();
      expect(bar.items()).toEqual([]);
      sent.length = 0;

      change(machine("washer", cycle, options));
      await settle();
      await vi.advanceTimersByTimeAsync(minute);
      change(machine("washer", cycle));
      await settle();
      expect(bar.items()).toEqual([]);
      expect(sent).toEqual([]);

      change(machine("washer", finished(ago(0))));
      await settle();
      expect(bar.items()).toMatchObject([{ state: "finished" }]);
    },
  );

  it("forgets a dismissed Finished when the offline machine is removed", async () => {
    const { bar, change } = home();
    await bar.start();
    const cycle = finished(ago(0));
    change(machine("washer", cycle));
    await settle();
    bar.seen("machine:washer");
    await settle();
    change(machine("washer", cycle, { availability: "offline" }));
    await settle();
    change(null, "washer");
    await settle();

    change(machine("washer", cycle));
    await settle();
    expect(bar.items()).toMatchObject([{ state: "finished" }]);
  });

  it("stays while it runs when someone opens it from the bar", async () => {
    const { bar, change } = home();
    await bar.start();
    change(machine("washer", running(ago(0))));
    await settle();

    expect(bar.seen("machine:washer")).toBe(true);
    await settle();
    expect(bar.items()).toHaveLength(1);
  });

  it("becomes a running item again when it starts again", async () => {
    const { bar, change } = home();
    await bar.start();
    change(machine("washer", finished(ago(0))));
    await settle();
    await vi.advanceTimersByTimeAsync(minute);
    const since = ago(0);
    change(machine("washer", running(since)));
    await settle();

    expect(bar.items()).toMatchObject([
      { id: "machine:washer", state: "running", since },
    ]);
  });

  it("is not there while its plug is off or doesn't answer", async () => {
    const { bar, change } = home();
    await bar.start();
    change(machine("washer", finished(ago(0)), { on: false }));
    change(machine("dryer", running(ago(0)), { availability: "offline" }));
    await settle();
    expect(bar.items()).toEqual([]);

    change(machine("dryer", running(ago(0))));
    await settle();
    expect(bar.items()).toHaveLength(1);
    change(machine("dryer", running(ago(0)), { on: false }));
    await settle();
    expect(bar.items()).toEqual([]);
  });

  it("goes when the machine stops running or is removed", async () => {
    const { bar, change } = home();
    await bar.start();
    change(machine("washer", running(ago(0))));
    change(machine("dryer", running(ago(0))));
    await settle();
    expect(bar.items()).toHaveLength(2);

    change(machine("washer", undefined));
    change(null, "dryer");
    await settle();
    expect(bar.items()).toEqual([]);
  });

  it("follows the machine to another room", async () => {
    const { bar, change } = home();
    await bar.start();
    const since = ago(0);
    change(machine("washer", running(since)));
    change(machine("washer", running(since), { roomId: "utility" }));
    await settle();

    expect(bar.items()).toMatchObject([{ room: "utility" }]);
  });

  it("knows only machines' and the update's ids as seen", async () => {
    const { bar } = home();
    await bar.start();
    expect(bar.seen("player:kitchen:media")).toBe(false);
  });
});

it("comes from what a washer's plug draws, and leaves once someone opens it", async () => {
  vi.useRealTimers();
  // The bar gathers each step's changes in a microtask.
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const { core, maya, id } = await washerHome();
  const items = async () =>
    (
      (
        await get(core, "/api/notification-bar", { token: maya.token })
      ).json() as { items: NotificationBarItem[] }
    ).items.filter((item) => item.kind === "machine");
  const started = core.now().toISOString();
  await draws(2000);
  core.advance(minute);
  await draws(2100);
  await flush();
  expect(await items()).toEqual([
    {
      kind: "machine",
      id: `machine:${id}`,
      device: id,
      room: null,
      state: "running",
      since: started,
    },
  ]);

  core.advance(40 * minute);
  await draws(2);
  for (let each = 1; each <= 5; each++) {
    core.advance(minute);
    await draws(2 + each / 10);
  }
  await flush();
  expect(await items()).toMatchObject([
    { state: "finished", since: core.now().toISOString() },
  ]);

  const seen = await post(
    core,
    "/api/notification-bar/seen",
    { id: `machine:${id}` },
    { token: maya.token },
  );
  expect(seen.statusCode).toBe(204);
  await flush();
  expect(await items()).toEqual([]);
});
