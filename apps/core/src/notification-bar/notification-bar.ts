import type {
  AppInfo,
  DeviceInfo,
  NotificationBarItem,
  NotificationBarPlaying,
  NotificationBarStarting,
} from "@meetsanctum/app-sdk";

// The notification bar's items, which the core keeps for every screen: what
// plays, one item per shared stream, and Sanctum starting its apps. The list
// belongs to the home, so a screen that opens later sees what one already
// open sees. Its order is the bar's: apps starting in front, since they
// explain tiles that still say Starting, then what plays, the most recently
// started first.

/** How long an item whose players all paused stays on the bar. */
export const pausedStaysMs = 10 * 60_000;
/** How long the bar says every app has started before that item goes. */
export const startedStaysMs = 4_000;

type Media = Extract<DeviceInfo["capabilities"][number], { kind: "media" }>;

type Player = {
  device: string;
  capability: string;
  driver: string;
  roomId: string | null;
  group: string | undefined;
  playing: boolean;
  // When it began to play, pause or load, which picks who started a stream.
  since: number;
};

export function createNotificationBar(options: {
  devices: { list(): DeviceInfo[] };
  apps: {
    list(): Pick<AppInfo, "id" | "state" | "run">[];
    whenInstalled(): Promise<void>;
  };
  publish?: (items: NotificationBarItem[]) => void;
  now: () => Date;
}) {
  const players = new Map<string, Player>();
  // When each item whose players all paused was found paused.
  const pausedAt = new Map<string, number>();
  let starting: "before" | "under way" | "over" = "before";
  let startedAt: number | undefined;
  let items: NotificationBarItem[] = [];
  let published = "[]";
  let scheduled = false;
  let isClosed = false;
  let expiry: ReturnType<typeof setTimeout> | undefined;

  const now = () => options.now().getTime();

  // `began` says when a player found already playing began.
  function see(
    device: DeviceInfo,
    at: number,
    began: (capability: Media) => number = () => at,
  ) {
    const id = (capability: string) => `${device.id}\n${capability}`;
    for (const key of players.keys()) {
      if (key.startsWith(`${device.id}\n`)) {
        const capability = key.slice(device.id.length + 1);
        if (!device.capabilities.some((each) => each.id === capability)) {
          players.delete(key);
        }
      }
    }
    for (const capability of device.capabilities) {
      if (capability.kind !== "media") continue;
      const key = id(capability.id);
      const state = active(device, capability);
      if (!state) {
        players.delete(key);
        continue;
      }
      // One that moves to another stream joins it now.
      const was = players.get(key);
      players.set(key, {
        device: device.id,
        capability: capability.id,
        driver: device.driver,
        roomId: device.roomId,
        group: state.group,
        playing: state.activity !== "paused",
        since: was && was.group === state.group ? was.since : began(capability),
      });
    }
  }

  function forget(device: string) {
    for (const key of players.keys()) {
      if (key.startsWith(`${device}\n`)) players.delete(key);
    }
  }

  function playingItems(at: number): {
    items: NotificationBarPlaying[];
    expires?: number;
  } {
    const streams = new Map<string, Player[]>();
    for (const player of players.values()) {
      // Players of one driver that report the same key share a stream.
      const id =
        player.group === undefined
          ? `player:${player.device}:${player.capability}`
          : `group:${player.driver}:${player.group}`;
      streams.set(id, [...(streams.get(id) ?? []), player]);
    }
    for (const id of pausedAt.keys()) {
      if (!streams.has(id)) pausedAt.delete(id);
    }
    let expires: number | undefined;
    const kept: { item: NotificationBarPlaying; since: number }[] = [];
    for (const [id, members] of streams) {
      members.sort(
        (a, b) =>
          a.since - b.since ||
          a.device.localeCompare(b.device) ||
          a.capability.localeCompare(b.capability),
      );
      const playing = members.some((each) => each.playing);
      if (playing) {
        pausedAt.delete(id);
      } else {
        const paused = pausedAt.get(id) ?? at;
        pausedAt.set(id, paused);
        const ends = paused + pausedStaysMs;
        if (ends <= at) continue;
        expires = Math.min(expires ?? ends, ends);
      }
      kept.push({
        since: members[0]!.since,
        item: {
          kind: "playing",
          id,
          rooms: [
            ...new Set(members.flatMap(({ roomId }) => roomId ?? [])),
          ].sort(),
          players: members.map(({ device, capability }) => ({
            device,
            capability,
          })),
          playing,
        },
      });
    }
    kept.sort(
      (a, b) => b.since - a.since || a.item.id.localeCompare(b.item.id),
    );
    return { items: kept.map(({ item }) => item), expires };
  }

  function startingItem(at: number): {
    item?: NotificationBarStarting;
    expires?: number;
  } {
    if (starting !== "under way") return {};
    const apps = options.apps.list().filter((app) => starts(app.state));
    const started = apps.filter((app) => !isStarting(app)).length;
    if (apps.length === 0) {
      starting = "over";
      return {};
    }
    if (started < apps.length) {
      startedAt = undefined;
    } else {
      startedAt ??= at;
      const ends = startedAt + startedStaysMs;
      if (ends <= at) {
        starting = "over";
        return {};
      }
      return {
        item: { kind: "starting", id: "starting", started, total: apps.length },
        expires: ends,
      };
    }
    return {
      item: { kind: "starting", id: "starting", started, total: apps.length },
    };
  }

  function collect() {
    const at = now();
    const start = startingItem(at);
    const playing = playingItems(at);
    const ends = [start.expires, playing.expires].filter(
      (each) => each !== undefined,
    );
    clearTimeout(expiry);
    expiry = undefined;
    if (ends.length > 0 && !isClosed) {
      expiry = setTimeout(changed, Math.max(0, Math.min(...ends) - at));
    }
    return [...(start.item ? [start.item] : []), ...playing.items];
  }

  function changed() {
    if (scheduled || isClosed) return;
    scheduled = true;
    // Several devices and apps often change in one step.
    queueMicrotask(() => {
      scheduled = false;
      if (isClosed) return;
      const next = collect();
      const key = JSON.stringify(next);
      if (key === published) return;
      items = next;
      published = key;
      options.publish?.(next);
    });
  }

  return {
    /** The bar's items, front first. */
    items: () => items,

    /**
     * Begins with every player as it stands, and Sanctum starting its apps
     * once they're installed.
     */
    async start() {
      const at = now();
      for (const device of options.devices.list()) {
        // One already playing began when it last changed, near enough.
        see(device, at, ({ changedAt }) => {
          const since = changedAt ? Date.parse(changedAt) : NaN;
          return Number.isNaN(since) ? at : Math.min(since, at);
        });
      }
      changed();
      await options.apps.whenInstalled();
      if (isClosed) return;
      starting = "under way";
      changed();
    },

    deviceChanged({
      id,
      before,
      after,
    }: {
      id: string;
      before: DeviceInfo | null;
      after: DeviceInfo | null;
    }) {
      if (!hasMedia(before) && !hasMedia(after)) return;
      if (after) see(after, now());
      else forget(id);
      changed();
    },

    /** An app's state changed, or an app came or went. */
    appChanged() {
      if (starting === "under way") changed();
    },

    close() {
      isClosed = true;
      clearTimeout(expiry);
      expiry = undefined;
    },
  };
}

export type NotificationBar = ReturnType<typeof createNotificationBar>;

const hasMedia = (device: DeviceInfo | null) =>
  device?.capabilities.some(({ kind }) => kind === "media") ?? false;

// A player is on the bar while it is reachable and on, with something
// playing, paused or loading.
function active(
  { availability }: DeviceInfo,
  { state }: Media,
): NonNullable<Media["state"]> | undefined {
  if (availability === "offline" || !state || state.on === false) return;
  return state.activity === "idle" ? undefined : state;
}

// Apps that are meant to run: not paused, stopped or turned off.
const starts = (state: AppInfo["state"]) =>
  state !== "paused" && state !== "stopped" && state !== "off";

// Still on its way up, or waiting its turn in an update. One that waits for
// something of its own, such as a stick nobody plugged in, has done what
// starting does, and so has one that failed.
function isStarting({ state, run }: Pick<AppInfo, "state" | "run">) {
  if (state === "starting" || state === "restarting") return true;
  return (
    state === "waiting" &&
    (run?.waitingCode === "updateTurn" || run?.waitingCode === "goBackTurn")
  );
}
