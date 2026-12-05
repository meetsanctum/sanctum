import type {
  AppInfo,
  DeviceInfo,
  MediaState,
  NotificationBarItem,
} from "@meetsanctum/app-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createNotificationBar,
  pausedStaysMs,
  startedStaysMs,
} from "../src/notification-bar/notification-bar.js";

// The notification bar's items: what plays, one item per shared stream, and
// Sanctum starting its apps, in the bar's order, sent once per change.

type App = Pick<AppInfo, "id" | "state" | "run">;

function player(
  id: string,
  state: Partial<MediaState> | null,
  options: {
    roomId?: string | null;
    driver?: string;
    availability?: DeviceInfo["availability"];
    changedAt?: string | null;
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
        state: state && ({ activity: "idle", ...state } as MediaState),
        observed: null,
        desired: null,
        sync: "synced",
        setBy: null,
        changedAt: options.changedAt ?? null,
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
  const bar = createNotificationBar({
    devices: { list: () => devices },
    apps: {
      list: () => apps,
      whenInstalled: () => options.installed ?? Promise.resolve(),
    },
    publish: (items) => sent.push(items),
    now: () => new Date(),
  });
  return {
    bar,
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
      player("d", { activity: "playing", group: "g" }, { driver: "other" }),
    );
    await settle();

    expect(bar.items()).toEqual([
      expect.objectContaining({ id: "group:other:g" }),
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

    await vi.advanceTimersByTimeAsync(pausedStaysMs - 1);
    expect(bar.items()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(bar.items()).toEqual([]);
    expect(sent.at(-1)).toEqual([]);

    change(player("box", { activity: "playing" }));
    await settle();
    expect(bar.items()).toEqual([expect.objectContaining({ playing: true })]);

    // Paused again, it stays another 10 minutes from then.
    change(player("box", { activity: "paused" }));
    await vi.advanceTimersByTimeAsync(pausedStaysMs - 1);
    expect(bar.items()).toHaveLength(1);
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

  it("ignores devices without a player, and sends nothing that didn't change", async () => {
    const { bar, change, sent } = home();
    await bar.start();
    await settle();
    const before = sent.length;
    change({ ...player("lamp", null), capabilities: [] } as DeviceInfo);
    change(player("box", { activity: "playing", volume: 10 }));
    change(player("box", { activity: "playing", volume: 20 }));
    await settle();
    change(player("box", { activity: "playing", volume: 30 }));
    await settle();
    expect(sent.slice(before)).toEqual([
      [expect.objectContaining({ id: "player:box:media" })],
    ]);
  });
});

describe("Sanctum starting", () => {
  const app = (id: string, state: AppInfo["state"], run?: AppInfo["run"]) => ({
    id,
    state,
    run,
  });

  it("counts apps once they're installed, until each has started", async () => {
    let installed!: () => void;
    const { bar, apps } = home({
      installed: new Promise((resolve) => (installed = resolve)),
      apps: [
        app("a", "starting"),
        app("b", "starting"),
        app("off", "off"),
        app("paused", "paused"),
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

    apps([app("a", "running"), app("b", "starting")]);
    await settle();
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 1, total: 2 },
    ]);

    // One that failed, or waits for something of its own, is done starting.
    apps([
      app("a", "running"),
      app("b", "waiting", { since: "", ownWait: true }),
    ]);
    await settle();
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 2, total: 2 },
    ]);

    await vi.advanceTimersByTimeAsync(startedStaysMs);
    expect(bar.items()).toEqual([]);

    // It doesn't come back while Sanctum runs.
    apps([app("a", "restarting"), app("b", "running")]);
    await settle();
    expect(bar.items()).toEqual([]);
  });

  it("goes back to counting if an app starts again before it went", async () => {
    const { bar, apps } = home({ apps: [app("a", "running")] });
    await bar.start();
    await settle();
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 1, total: 1 },
    ]);
    await vi.advanceTimersByTimeAsync(startedStaysMs - 1);
    apps([app("a", "restarting")]);
    await settle();
    await vi.advanceTimersByTimeAsync(startedStaysMs);
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 0, total: 1 },
    ]);
  });

  it("counts an app waiting its turn in an update as starting", async () => {
    const { bar } = home({
      apps: [
        app("a", "waiting", { since: "", waitingCode: "updateTurn" }),
        app("b", "failed"),
      ],
    });
    await bar.start();
    await settle();
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 1, total: 2 },
    ]);
  });

  it("shows nothing for a home with no apps to start", async () => {
    const { bar, sent } = home({ apps: [app("off", "off")] });
    await bar.start();
    await settle();
    expect(bar.items()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("stands in front of what plays", async () => {
    const { bar } = home({
      apps: [app("a", "starting")],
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

it("stops its timers and sends nothing once closed", async () => {
  const { bar, change, sent } = home();
  await bar.start();
  change(player("box", { activity: "paused" }));
  await settle();
  const before = sent.length;
  bar.close();
  change(player("box", { activity: "playing" }));
  await vi.advanceTimersByTimeAsync(pausedStaysMs);
  expect(sent).toHaveLength(before);
  expect(vi.getTimerCount()).toBe(0);
});
