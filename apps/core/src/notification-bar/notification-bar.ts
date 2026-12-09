import type {
  AppRun,
  AppState,
  DeviceInfo,
  NotificationBarItem,
  NotificationBarMachine,
  NotificationBarPlaying,
  NotificationBarStarting,
} from "@meetsanctum/app-sdk";

import { createMachineItems } from "./machine-items.js";
import { createUpdateItem, type UpdateReport } from "./update-item.js";

// The notification bar's items, which the core keeps for every screen: what
// plays, one item per shared stream, a washing machine, a dryer or a
// dishwasher while it runs and once it has finished (machine-items.ts),
// Sanctum starting its apps, and its update (update-item.ts). The list belongs to the home, so a screen that
// opens later sees what one already open sees. Its order is the bar's: apps
// starting in front, since they explain tiles that still say Starting, then
// the update where it changes something for the home (going back, done or
// failed), then what plays and the machines, the most recently started or
// finished first, and last an
// update that only downloads or backs up, which changes nothing yet.

/** How long an item whose players all paused stays on the bar. */
const pausedStaysMs = 10 * 60_000;
/** How long the bar says every app has started before that item goes. */
const startedStaysMs = 4_000;

type Media = Extract<DeviceInfo["capabilities"][number], { kind: "media" }>;

type Player = {
  device: string;
  capability: string;
  driver: string;
  roomId: string | null;
  group: string | undefined;
  pausedAt: number | undefined;
  // When the player joined, which orders the players within a stream.
  since: number;
};

type AppRunState = { state: AppState; waitingCode?: AppRun["waitingCode"] };

function streamId({ device, capability, driver, group }: Player) {
  // Players of one driver that report the same key share a stream.
  return group === undefined
    ? `player:${device}:${capability}`
    : `group:${driver}:${group}`;
}

export function createNotificationBar(options: {
  devices: { list(): DeviceInfo[] };
  apps: {
    runStates(): AppRunState[];
    whenInstalled(): Promise<void>;
  };
  /** The manager's report on the last update, when the core has one. */
  update?: { status(): Promise<UpdateReport> };
  publish?: (items: NotificationBarItem[]) => void;
  now: () => Date;
}) {
  const players = new Map<string, Map<string, Player>>();
  const streamTimes = new Map<
    string,
    { since: number; pausedAt: number | undefined }
  >();
  let starting: "before" | "under way" | "over" = "before";
  let startedAt: number | undefined;
  let items: NotificationBarItem[] = [];
  let published = "[]";
  let scheduled = false;
  let hasStarted = false;
  let isClosed = false;
  let expiry: ReturnType<typeof setTimeout> | undefined;

  const now = () => options.now().getTime();
  const update =
    options.update &&
    createUpdateItem({ status: options.update.status, changed, now });
  const machines = createMachineItems();

  // `began` uses the saved report time for a player found at startup.
  function see(
    device: DeviceInfo,
    at: number,
    began: (capability: Media) => number = () => at,
  ) {
    const previous = players.get(device.id);
    const next = new Map<string, Player>();
    let differs = false;
    for (const capability of device.capabilities) {
      if (capability.kind !== "media") continue;
      const state = active(device, capability);
      if (!state) continue;
      const was = previous?.get(capability.id);
      const sameStream =
        was?.driver === device.driver && was.group === state.group;
      const since = sameStream ? was.since : began(capability);
      const pausedAt =
        state.activity === "paused"
          ? ((sameStream ? was.pausedAt : undefined) ?? began(capability))
          : undefined;
      if (
        sameStream &&
        was.roomId === device.roomId &&
        was.pausedAt === pausedAt
      ) {
        next.set(capability.id, was);
        continue;
      }
      const player = {
        device: device.id,
        capability: capability.id,
        driver: device.driver,
        roomId: device.roomId,
        group: state.group,
        pausedAt,
        since,
      };
      if (pausedAt === undefined) {
        // A reported resume ends the pause even if another report arrives
        // before the next snapshot is published.
        const timing = streamTimes.get(streamId(player));
        if (timing) timing.pausedAt = undefined;
      }
      next.set(capability.id, player);
      differs = true;
    }
    if (!differs && next.size === (previous?.size ?? 0)) return false;
    if (next.size === 0) players.delete(device.id);
    else players.set(device.id, next);
    return true;
  }

  function playingItems(at: number): {
    items: { item: NotificationBarPlaying; since: number }[];
    expires?: number;
  } {
    const streams = new Map<string, Player[]>();
    for (const device of players.values()) {
      for (const player of device.values()) {
        const id = streamId(player);
        const members = streams.get(id);
        if (members) members.push(player);
        else streams.set(id, [player]);
      }
    }
    for (const id of streamTimes.keys()) {
      if (!streams.has(id)) streamTimes.delete(id);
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
      const prior = streamTimes.get(id);
      const timing = prior ?? { since: members[0]!.since, pausedAt: undefined };
      streamTimes.set(id, timing);
      const playing = members.some((each) => each.pausedAt === undefined);
      if (playing) {
        timing.pausedAt = undefined;
      } else {
        // A stream found paused at startup has been paused since its last
        // player paused. A live stream can also become paused as a player leaves.
        timing.pausedAt ??= prior
          ? at
          : members.reduce(
              (latest, each) => Math.max(latest, each.pausedAt!),
              -Infinity,
            );
        const ends = timing.pausedAt + pausedStaysMs;
        if (ends <= at) continue;
        expires = Math.min(expires ?? ends, ends);
      }
      kept.push({
        since: timing.since,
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
    return { items: kept, expires };
  }

  function startingItem(at: number): {
    item?: NotificationBarStarting;
    expires?: number;
  } {
    if (starting !== "under way") return {};
    const apps = options.apps.runStates().filter((app) => starts(app.state));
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
    const machine = machines.items(at);
    const updating = update?.item(at, starting === "over") ?? {};
    const ends = [
      start.expires,
      playing.expires,
      machine.expires,
      updating.expires,
    ].filter((each) => each !== undefined);
    clearTimeout(expiry);
    expiry = undefined;
    if (ends.length > 0 && !isClosed) {
      expiry = setTimeout(changed, Math.max(0, Math.min(...ends) - at));
    }
    const quiet =
      updating.item?.step === "downloading" ||
      updating.item?.step === "backingUp";
    const underWay: {
      item: NotificationBarPlaying | NotificationBarMachine;
      since: number;
    }[] = [...playing.items, ...machine.items];
    underWay.sort(
      (a, b) => b.since - a.since || a.item.id.localeCompare(b.item.id),
    );
    return [
      ...(start.item ? [start.item] : []),
      ...(updating.item && !quiet ? [updating.item] : []),
      ...underWay.map(({ item }) => item),
      ...(updating.item && quiet ? [updating.item] : []),
    ];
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
     * Begins with every player as it stands, the update the manager reports,
     * and Sanctum starting its apps once they're installed.
     */
    async start() {
      if (hasStarted || isClosed) return;
      hasStarted = true;
      update?.start();
      const at = now();
      for (const device of options.devices.list()) {
        machines.see(device);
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
      if (!hasStarted || isClosed) return;
      let differs = false;
      if (hasMedia(before) || hasMedia(after)) {
        differs = after ? see(after, now()) : players.delete(id);
      }
      if (machines.follows(id) || after?.cycle) {
        const machine = after ? machines.see(after) : machines.forget(id);
        differs ||= machine;
      }
      if (differs) changed();
    },

    /** An app's state changed, or an app came or went. */
    appChanged() {
      if (starting === "under way") changed();
    },

    /** Someone started an update, which the bar follows from now. */
    updateStarted() {
      update?.started();
    },

    /**
     * Someone has seen an item that stays until then: a failed update, once
     * they opened Updates, or a machine's Finished, once they opened its
     * page from the bar. Returns whether the item was one.
     */
    seen(id: string) {
      if (machines.seen(id)) {
        changed();
        return true;
      }
      if (id !== "update" || !update) return false;
      update.seen();
      return true;
    },

    close() {
      isClosed = true;
      update?.close();
      clearTimeout(expiry);
      expiry = undefined;
    },
  };
}

export type NotificationBar = ReturnType<typeof createNotificationBar>;

const hasMedia = (device: DeviceInfo | null) =>
  device?.capabilities.some(({ kind }) => kind === "media") ?? false;

// Follow the player's reports so a pending command cannot resume or
// remove an item before the player confirms it.
function active(
  { availability }: DeviceInfo,
  { observed }: Media,
): NonNullable<Media["observed"]> | undefined {
  if (availability === "offline" || !observed || observed.on === false) return;
  return observed.activity === "idle" ? undefined : observed;
}

// Apps that are meant to run: not paused, stopped or turned off.
const starts = (state: AppState) =>
  state !== "paused" && state !== "stopped" && state !== "off";

// Still on its way up, or waiting its turn in an update. One that waits for
// something of its own, such as a stick nobody plugged in, has done what
// starting does, and so has one that failed.
function isStarting({ state, waitingCode }: AppRunState) {
  if (state === "starting" || state === "restarting") return true;
  return (
    state === "waiting" &&
    (waitingCode === "updateTurn" ||
      waitingCode === "goBackTurn" ||
      waitingCode === "dataBack")
  );
}
