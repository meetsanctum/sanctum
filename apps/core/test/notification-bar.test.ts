import type {
  DeviceInfo,
  MediaState,
  NotificationBarItem,
} from "@meetsanctum/app-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNotificationBar } from "../src/notification-bar/notification-bar.js";

// The notification bar's items: what plays, one item per shared stream, and
// Sanctum starting its apps, in the bar's order, sent once per change.

type App = ReturnType<
  Parameters<typeof createNotificationBar>[0]["apps"]["runStates"]
>[number];
const tenMinutes = 10 * 60_000;
const fourSeconds = 4_000;

function player(
  id: string,
  state: Partial<MediaState> | null,
  options: {
    roomId?: string | null;
    driver?: string;
    availability?: DeviceInfo["availability"];
    changedAt?: string | null;
    desired?: Partial<MediaState>;
  } = {},
): DeviceInfo {
  return {
    id,
    name: id,
    driver: options.driver ?? "sanctum.example",
    roomId: options.roomId === undefined ? "living" : options.roomId,
    availability: options.availability ?? "online",
    capabilities: [
      {
        id: "media",
        kind: "media",
        features: { power: true, playback: [], volume: "level", mute: false },
        state: state && { activity: "idle", ...state, ...options.desired },
        observed: state && { activity: "idle", ...state },
        desired: options.desired ?? null,
        sync: options.desired ? "pending" : "synced",
        setBy: null,
        changedAt: options.changedAt ?? null,
        readingError: false,
      },
    ],
  } as unknown as DeviceInfo;
}

function home(
  options: {
    devices?: DeviceInfo[];
    apps?: App[];
    installed?: Promise<void>;
  } = {},
) {
  let devices = options.devices ?? [];
  let apps = options.apps ?? [];
  const sent: NotificationBarItem[][] = [];
  const runStates = vi.fn(() => apps);
  const bar = createNotificationBar({
    devices: { list: () => devices },
    apps: {
      runStates,
      whenInstalled: () => options.installed ?? Promise.resolve(),
    },
    publish: (items) => sent.push(items),
    now: () => new Date(),
  });
  return {
    bar,
    runStates,
    sent,
    // A device changes as the event bus says.
    change(after: DeviceInfo | null, id = after?.id ?? "") {
      const before = devices.find((each) => each.id === id) ?? null;
      devices = [
        ...devices.filter((each) => each.id !== id),
        ...(after ? [after] : []),
      ];
      bar.deviceChanged({ id, before, after });
    },
    apps(next: App[]) {
      apps = next;
      bar.appChanged();
    },
  };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-05T10:00:00Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("something playing", () => {
  it("is one item per player, the most recently started first", async () => {
    const { bar, change } = home();
    await bar.start();
    change(player("kitchen", { activity: "playing" }, { roomId: "kitchen" }));
    await vi.advanceTimersByTimeAsync(1000);
    change(player("office", { activity: "paused" }, { roomId: "office" }));
    await settle();

    expect(bar.items()).toEqual([
      {
        kind: "playing",
        id: "player:office:media",
        rooms: ["office"],
        players: [{ device: "office", capability: "media" }],
        playing: false,
      },
      {
        kind: "playing",
        id: "player:kitchen:media",
        rooms: ["kitchen"],
        players: [{ device: "kitchen", capability: "media" }],
        playing: true,
      },
    ]);
  });

  it("joins players of one driver that report one group, the first in front", async () => {
    const { bar, change } = home();
    await bar.start();
    change(
      player("b", { activity: "playing", group: "g" }, { roomId: "office" }),
    );
    await vi.advanceTimersByTimeAsync(1000);
    change(
      player("a", { activity: "playing", group: "g" }, { roomId: "bedroom" }),
    );
    change(
      player("c", { activity: "playing", group: "g" }, { roomId: "office" }),
    );
    // Another driver's key is its own, however it reads.
    change(
      player(
        "d",
        { activity: "playing", group: "g" },
        { driver: "sanctum.example.other" },
      ),
    );
    await settle();

    expect(bar.items()).toEqual([
      expect.objectContaining({ id: "group:sanctum.example.other:g" }),
      {
        kind: "playing",
        id: "group:sanctum.example:g",
        rooms: ["bedroom", "office"],
        players: [
          { device: "b", capability: "media" },
          { device: "a", capability: "media" },
          { device: "c", capability: "media" },
        ],
        playing: true,
      },
    ]);
  });

  it("counts a player that moves to another stream as joining it now", async () => {
    const { bar, change } = home();
    await bar.start();
    change(player("a", { activity: "playing", group: "one" }));
    await vi.advanceTimersByTimeAsync(1000);
    change(player("b", { activity: "playing", group: "two" }));
    await vi.advanceTimersByTimeAsync(1000);
    change(player("a", { activity: "playing", group: "two" }));
    await settle();
    expect(bar.items()).toEqual([
      expect.objectContaining({
        id: "group:sanctum.example:two",
        players: [
          { device: "b", capability: "media" },
          { device: "a", capability: "media" },
        ],
      }),
    ]);
  });

  it("keeps a stream's start time while any of its players remain", async () => {
    const { bar, change } = home();
    await bar.start();
    const stream = { activity: "playing", group: "shared" } as const;
    change(player("first", stream));
    await vi.advanceTimersByTimeAsync(1000);
    change(player("solo", { activity: "playing" }));
    await vi.advanceTimersByTimeAsync(1000);
    change(player("second", stream));
    await settle();

    const shared = "group:sanctum.example:shared";
    const order = () => bar.items().map(({ id }) => id);
    expect(order()).toEqual(["player:solo:media", shared]);
    change(null, "first");
    await settle();
    expect(order()).toEqual(["player:solo:media", shared]);

    change(null, "second");
    await settle();
    change(player("first", stream));
    await settle();
    expect(order()).toEqual([shared, "player:solo:media"]);
  });

  it("leaves out players that are idle, off, offline or gone", async () => {
    const { bar, change } = home({
      devices: [
        player("idle", { activity: "idle" }),
        player("off", { activity: "playing", on: false }),
        player("away", { activity: "playing" }, { availability: "offline" }),
        player("unknown", null),
        player("gone", { activity: "playing" }),
      ],
    });
    await bar.start();
    await settle();
    expect(bar.items().map(({ id }) => id)).toEqual(["player:gone:media"]);

    change(null, "gone");
    await settle();
    expect(bar.items()).toEqual([]);
  });

  it("drops a player when a different capability reuses its ID", async () => {
    const media = player("box", { activity: "playing" });
    const { bar, change } = home({ devices: [media] });
    await bar.start();
    expect(bar.items()).toHaveLength(1);

    change({
      ...media,
      capabilities: [
        {
          id: "media",
          kind: "switch",
          features: {},
          state: { on: true },
          observed: { on: true },
          desired: null,
          sync: "synced",
          setBy: null,
          changedAt: null,
          readingError: false,
        },
      ],
    });
    await settle();
    expect(bar.items()).toEqual([]);
  });

  it("counts a player loading as playing, and one with no room for Home alone", async () => {
    const { bar, change } = home();
    await bar.start();
    change(player("box", { activity: "loading" }, { roomId: null }));
    await settle();
    expect(bar.items()).toEqual([
      expect.objectContaining({ rooms: [], playing: true }),
    ]);
  });

  it("keeps a paused stream for 10 minutes, and brings it back when it plays", async () => {
    const { bar, change, sent } = home();
    await bar.start();
    change(player("box", { activity: "paused" }));
    await settle();
    expect(bar.items()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(tenMinutes - 1);
    expect(bar.items()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(bar.items()).toEqual([]);
    expect(sent.at(-1)).toEqual([]);

    change(player("box", { activity: "playing" }));
    await settle();
    expect(bar.items()).toEqual([expect.objectContaining({ playing: true })]);

    // Paused again, it stays another 10 minutes from then.
    change(player("box", { activity: "paused" }));
    await vi.advanceTimersByTimeAsync(tenMinutes - 1);
    expect(bar.items()).toHaveLength(1);
  });

  it("starts a shared stream's pause timeout when its last player pauses", async () => {
    const { bar, change } = home();
    await bar.start();
    const group = "shared";
    change(player("first", { group, activity: "playing" }));
    change(player("second", { group, activity: "playing" }));
    await settle();

    change(player("first", { group, activity: "paused" }));
    await vi.advanceTimersByTimeAsync(tenMinutes);
    expect(bar.items()).toEqual([expect.objectContaining({ playing: true })]);

    change(player("second", { group, activity: "paused" }));
    await vi.advanceTimersByTimeAsync(tenMinutes - 1);
    expect(bar.items()).toEqual([expect.objectContaining({ playing: false })]);
    await vi.advanceTimersByTimeAsync(1);
    expect(bar.items()).toEqual([]);
  });

  it("uses saved pause times for streams already paused at startup", async () => {
    const group = "shared";
    const old = { changedAt: "2026-12-05T09:49:00Z" };
    const latest = { changedAt: "2026-12-05T09:55:00Z" };
    const { bar } = home({
      devices: [
        player("expired", { activity: "paused" }, old),
        player("first", { group, activity: "paused" }, old),
        player("last", { group, activity: "paused" }, latest),
      ],
    });
    await bar.start();
    expect(bar.items()).toEqual([
      expect.objectContaining({
        id: "group:sanctum.example:shared",
        playing: false,
      }),
    ]);
    await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
    expect(bar.items()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(bar.items()).toEqual([]);
  });

  it("keeps the pause deadline when a play command goes unconfirmed", async () => {
    const { bar, change } = home();
    await bar.start();
    const paused = { activity: "paused" } as const;
    change(player("box", paused));
    await vi.advanceTimersByTimeAsync(tenMinutes - 1);

    change(player("box", paused, { desired: { activity: "playing" } }));
    await vi.advanceTimersByTimeAsync(1);
    expect(bar.items()).toEqual([]);
    change(player("box", paused));
    await settle();
    expect(bar.items()).toEqual([]);

    change(player("box", { activity: "playing" }));
    await settle();
    expect(bar.items()).toEqual([expect.objectContaining({ playing: true })]);
  });

  it("orders players already playing at start by when they last changed", async () => {
    const { bar } = home({
      devices: [
        player(
          "early",
          { activity: "playing" },
          { changedAt: "2026-12-05T09:00:00Z" },
        ),
        player(
          "late",
          { activity: "playing" },
          { changedAt: "2026-12-05T09:30:00Z" },
        ),
      ],
    });
    await bar.start();
    await settle();
    expect(bar.items().map(({ id }) => id)).toEqual([
      "player:late:media",
      "player:early:media",
    ]);
  });

  it("skips rebuilding the bar for changes that leave its players unchanged", async () => {
    const { bar, change, runStates, sent } = home({
      apps: [{ state: "starting" }],
    });
    await bar.start();
    await settle();
    change(player("box", { activity: "playing", volume: 10 }));
    await settle();
    const before = sent.length;
    runStates.mockClear();

    change({ ...player("lamp", null), capabilities: [] });
    change(player("box", { activity: "playing", volume: 20 }));
    await settle();

    expect(runStates).not.toHaveBeenCalled();
    expect(sent).toHaveLength(before);
  });
});

describe("Sanctum starting", () => {
  it("counts apps once they're installed, until each has started", async () => {
    let installed!: () => void;
    const { bar, apps } = home({
      installed: new Promise((resolve) => (installed = resolve)),
      apps: [
        { state: "starting" },
        { state: "starting" },
        { state: "off" },
        { state: "paused" },
      ],
    });
    const starting = bar.start();
    await settle();
    expect(bar.items()).toEqual([]);

    installed();
    await starting;
    await settle();
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 0, total: 2 },
    ]);

    apps([{ state: "running" }, { state: "starting" }]);
    await settle();
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 1, total: 2 },
    ]);

    // One that failed, or waits for something of its own, is done starting.
    apps([{ state: "running" }, { state: "waiting" }]);
    await settle();
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 2, total: 2 },
    ]);

    await vi.advanceTimersByTimeAsync(fourSeconds - 1);
    expect(bar.items()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(bar.items()).toEqual([]);

    // It doesn't come back while Sanctum runs.
    apps([{ state: "restarting" }, { state: "running" }]);
    await settle();
    expect(bar.items()).toEqual([]);
  });

  it("goes back to counting if an app starts again before it went", async () => {
    const { bar, apps } = home({ apps: [{ state: "running" }] });
    await bar.start();
    await settle();
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 1, total: 1 },
    ]);
    await vi.advanceTimersByTimeAsync(fourSeconds - 1);
    apps([{ state: "restarting" }]);
    await settle();
    await vi.advanceTimersByTimeAsync(fourSeconds);
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 0, total: 1 },
    ]);
  });

  it.each(["updateTurn", "goBackTurn", "dataBack"] as const)(
    "counts an app waiting for %s as starting",
    async (waitingCode) => {
      const { bar } = home({
        apps: [{ state: "waiting", waitingCode }, { state: "failed" }],
      });
      await bar.start();
      await settle();
      expect(bar.items()).toEqual([
        { kind: "starting", id: "starting", started: 1, total: 2 },
      ]);
    },
  );

  it("shows nothing for a home with no apps to start", async () => {
    const { bar, sent } = home({ apps: [{ state: "off" }] });
    await bar.start();
    await settle();
    expect(bar.items()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("stands in front of what plays", async () => {
    const { bar } = home({
      apps: [{ state: "starting" }],
      devices: [player("box", { activity: "playing" })],
    });
    await bar.start();
    await settle();
    expect(bar.items().map(({ kind }) => kind)).toEqual([
      "starting",
      "playing",
    ]);
  });
});

it("leaves device events to the initial scan until the bar starts", async () => {
  const { bar, change, sent } = home();
  change(player("box", { activity: "paused" }));
  await settle();
  expect(sent).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);

  await bar.start();
  expect(bar.items()).toEqual([expect.objectContaining({ playing: false })]);
  expect(vi.getTimerCount()).toBe(1);
});

it("stops its timers and sends nothing once closed", async () => {
  const { bar, change, sent } = home();
  await bar.start();
  change(player("box", { activity: "paused" }));
  await settle();
  const before = sent.length;
  expect(vi.getTimerCount()).toBe(1);
  bar.close();
  expect(vi.getTimerCount()).toBe(0);
  change(player("box", { activity: "playing" }));
  await vi.advanceTimersByTimeAsync(tenMinutes);
  expect(sent).toHaveLength(before);
});
