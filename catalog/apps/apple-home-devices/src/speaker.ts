import {
  ActionError,
  mediaPlaybacks,
  type AppContext,
  type DeviceRegistration,
  type MediaActivity,
  type MediaCommand,
  type MediaState,
} from "@meetsanctum/app-sdk";

import {
  Refused,
  type Player,
  type PlayerRequest,
} from "@meetsanctum/apple-home-connect";

import type { Boxes, PlayerEndpoint } from "./boxes.js";
import { logText } from "./connection.js";
import { createPictures } from "./pictures.js";
import {
  createPlayerLink,
  type PlayerLink,
  type PlayerTimings,
} from "./player-link.js";
import {
  activityOf,
  appOf,
  checkPlayback,
  itemOf,
  mediaOf,
  takesOf,
} from "./playing.js";
import { mediaId } from "./tv.js";

// One added HomePod: its player connection, which it pairs afresh without a
// code on each open, for what plays, playback and its volume. A HomePod has
// no power to turn and no sleep that ends the session, so the player is
// always wanted; while it's open the HomePod is online, and after a while
// without it, offline. What it plays comes as the HomePod means it: the
// library reads its reports.

export type SpeakerTimings = PlayerTimings & {
  /** How long without the player before the HomePod is offline. */
  offlineMs: number;
  /** How long the last state holds while the player is down. */
  holdMs: number;
  /** How long a start waits to hear from the player. */
  settleMs: number;
  /** How long a new item's report waits for its picture. */
  pictureWaitMs: number;
  /** How long changes gather before a report. */
  gatherMs: number;
  /** How long a command waits for the player to open. */
  commandWaitMs: number;
};

export const defaultSpeakerTimings = {
  offlineMs: 30_000,
  holdMs: 30_000,
  settleMs: 10_000,
  pictureWaitMs: 1_500,
  gatherMs: 300,
  commandWaitMs: 5_000,
};

export function speakerRegistrationOf(box: {
  key: string;
  name: string;
  model: string;
}): DeviceRegistration {
  return {
    key: box.key,
    name: box.name,
    manufacturer: "Apple",
    model: box.model,
    type: "media-player",
    // A HomePod only plays: what the household sees is a speaker.
    shownAs: "speaker",
    capabilities: [
      {
        id: mediaId,
        kind: "media",
        features: {
          power: false,
          playback: [...mediaPlaybacks],
          volume: "level",
          mute: false,
          // It leaves an AirPlay session alone, and the others play on.
          leave: true,
        },
      },
    ],
  };
}

export type SpeakerOptions = {
  ctx: AppContext;
  key: string;
  name: string;
  model: string;
  boxes: Boxes;
  timings?: Partial<SpeakerTimings>;
  random?: () => number;
  now?: () => number;
};

export function createSpeaker(options: SpeakerOptions) {
  const { ctx, key, boxes } = options;
  const timings = { ...defaultSpeakerTimings, ...options.timings };
  const now = options.now ?? Date.now;

  const speaker = { name: options.name, model: options.model };

  let stopped = false;
  // Whether its registration is this app's, else it registers again.
  let upToDate = true;
  let startedAt = now();
  let settled = false;
  let desiredOnline: boolean | null = null;
  let reportedOnline: boolean | null = null;
  let availabilityReport: Promise<void> | null = null;
  let availabilityRetry: NodeJS.Timeout | null = null;
  let offline: NodeJS.Timeout | null = null;
  let held: MediaState | null = null;
  let droppedAt: number | null = null;
  let reported: string | null = null;
  let reportAgain = false;
  let before: { item: string; activity: MediaActivity } | null = null;
  let gather: NodeJS.Timeout | null = null;
  let wake: { timer: NodeJS.Timeout; at: number } | null = null;
  let updates = Promise.resolve();

  function schedule() {
    if (stopped || gather) return;
    gather = setTimeout(() => {
      gather = null;
      updates = updates.then(publish, publish);
    }, timings.gatherMs);
  }

  function wakeAt(at: number) {
    // Keep the earliest deadline. Its report schedules any later ones.
    if (stopped || (wake && wake.at <= at)) return;
    if (wake) clearTimeout(wake.timer);
    const timer = setTimeout(
      () => {
        wake = null;
        schedule();
      },
      Math.max(0, at - now()),
    );
    wake = { timer, at };
  }

  function say(on: boolean) {
    if (on === desiredOnline) return;
    desiredOnline = on;
    if (availabilityRetry) clearTimeout(availabilityRetry);
    availabilityRetry = null;
    sendAvailability();
  }

  function sendAvailability() {
    const on = desiredOnline;
    if (stopped || availabilityReport || on === null || on === reportedOnline)
      return;
    availabilityReport = Promise.resolve()
      .then(async () => {
        try {
          await ctx.devices.report({
            key,
            availability: on ? "online" : "offline",
          });
          reportedOnline = on;
        } catch {
          // A failed response can also mean the core received the report.
          reportedOnline = null;
          if (!stopped && desiredOnline === on) {
            availabilityRetry = setTimeout(() => {
              availabilityRetry = null;
              sendAvailability();
            }, timings.offlineMs);
          }
        }
      })
      .finally(() => {
        availabilityReport = null;
        if (!availabilityRetry) sendAvailability();
      });
  }

  // Offline once the player has been down this long.
  function goingOffline() {
    if (offline || stopped) return;
    offline = setTimeout(() => {
      offline = null;
      if (!player.player && !stopped) say(false);
    }, timings.offlineMs);
  }

  const player: PlayerLink = createPlayerLink({
    key,
    boxes,
    transient: true,
    timings: options.timings,
    random: options.random,
    now,
    news: {
      // It has no sleep to end its session on: a close is a drop.
      slept() {},
      changed() {
        const open = player.player;
        if (open || player.failed) settled = true;
        if (open) {
          droppedAt = null;
          if (offline) clearTimeout(offline);
          offline = null;
          say(true);
        } else {
          goingOffline();
          if (held && droppedAt === null) {
            droppedAt = now();
          }
        }
        schedule();
      },
      // Without keys, its pairing is never lost.
      lost() {},
      log: (message) => ctx.log(message),
    },
  });

  const pictures = createPictures({
    ctx,
    name: () => speaker.name,
    waitMs: timings.pictureWaitMs,
    now,
    current: () => player.player,
    schedule,
    wakeAt,
  });

  async function register() {
    try {
      await ctx.devices.register(
        speakerRegistrationOf({
          key,
          name: speaker.name,
          model: speaker.model,
        }),
      );
      reported = null;
    } catch (error) {
      ctx.log(
        `Couldn't update ${logText(speaker.name)}: ` +
          logText(error instanceof Error ? error.message : String(error)),
      );
    }
  }

  async function publish() {
    if (stopped) return;
    if (!upToDate) {
      await register();
      upToDate = true;
      if (stopped) return;
    }
    const state = await compose(player.player);
    if (state === null || stopped) return;
    const text = JSON.stringify(state);
    if (text === reported && !reportAgain) return;
    reportAgain = false;
    try {
      await ctx.devices.report({ key, states: { [mediaId]: state } });
      reported = text;
      pictures.named(state.media?.artwork ?? null);
    } catch (error) {
      ctx.log(
        `Couldn't pass on ${logText(speaker.name)}: ` +
          logText(error instanceof Error ? error.message : String(error)),
      );
    }
  }

  async function compose(open: Player | null): Promise<MediaState | null> {
    if (!open) {
      const holdUntil = droppedAt === null ? null : droppedAt + timings.holdMs;
      if (held && holdUntil !== null && now() < holdUntil) {
        wakeAt(holdUntil);
        return held;
      }
      const settleAt = startedAt + timings.settleMs;
      if (!settled && now() < settleAt) {
        wakeAt(settleAt);
        return null;
      }
      held = null;
      before = null;
      return { activity: "idle", app: null, media: null };
    }
    // Artwork can take time to upload. Read the track and session together.
    const playing = open.playing;
    const group = open.group;
    const item = itemOf(playing);
    const activity = activityOf(playing.state, item, before);
    const app = activity === "idle" ? null : appOf(playing);
    const media = activity === "idle" ? null : mediaOf(playing, now());
    const takes = activity === "idle" ? null : takesOf(open);
    if (media) {
      const picture = await pictures.pictureFor(open, playing, item);
      if (picture === "wait") return null;
      if (picture) media.artwork = picture;
    }
    const volume =
      open.volume === null ? {} : { volume: Math.round(open.volume) };
    const state: MediaState = {
      activity,
      app,
      media,
      ...(takes ? { takes } : {}),
      ...(group === null ? {} : { group }),
      ...volume,
    };
    before = { item, activity };
    held = state;
    return state;
  }

  async function connected() {
    const until = now() + timings.commandWaitMs;
    while (!player.player && !stopped && now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const open = player.player;
    if (!open) {
      throw new ActionError("conflict", `${speaker.name} isn't connected`);
    }
    return open;
  }

  async function playback(...request: PlayerRequest) {
    const open = await connected();
    checkPlayback(open, request[0], speaker.name);
    await open.send(...request);
  }

  // Out of its AirPlay session. The HomePod takes the request at once and
  // leaves some seconds later, which its report then says.
  async function leave() {
    const open = await connected();
    if (open.group === null) {
      throw new ActionError(
        "conflict",
        `${speaker.name} plays with no other speaker`,
      );
    }
    try {
      await open.leaveGroup();
    } catch (error) {
      if (error instanceof Refused) {
        throw new ActionError("conflict", error.message);
      }
      throw error;
    }
  }

  return {
    kind: "speaker" as const,
    get name() {
      return speaker.name;
    },
    get model() {
      return speaker.model;
    },

    start(at: PlayerEndpoint | null, opened?: Player) {
      startedAt = now();
      goingOffline();
      player.start(null, at, opened);
      schedule();
    },

    /** Registers it again on start where its playback is out of date. */
    outdated() {
      upToDate = false;
    },

    seen(at: PlayerEndpoint | null, name?: string, model?: string) {
      if (name) speaker.name = name;
      if (model) speaker.model = model;
      player.seen(at);
    },

    async command(command: MediaCommand) {
      if ("volume" in command) {
        const open = await connected();
        if (
          open.volume !== null &&
          Math.round(open.volume) === command.volume
        ) {
          reportAgain = true;
          schedule();
          return;
        }
        await open.setVolume(command.volume);
        return;
      }
      if ("activity" in command) {
        const open = await connected();
        const playing = command.activity === "playing";
        const state = open.playing.state;
        // A HomePod's short pause as a skip passes through it shows as
        // playing, so Play is sent where the player says it plays, unless the
        // app that plays doesn't take it then.
        if (
          (!playing && state === "paused") ||
          (playing && state === "playing" && open.can("play") === "no")
        ) {
          reportAgain = true;
          schedule();
          return;
        }
        checkPlayback(open, playing ? "play" : "pause", speaker.name);
        await open.send(playing ? "play" : "pause");
        if (playing && state === "playing") {
          reportAgain = true;
          schedule();
        }
        return;
      }
      if ("playback" in command) return playback(command.playback);
      if ("position" in command) return playback("seek", command.position);
      if ("leave" in command) return leave();
      throw new ActionError("not_found", "It takes no such command");
    },

    async stop() {
      stopped = true;
      if (gather) clearTimeout(gather);
      if (wake) clearTimeout(wake.timer);
      if (offline) clearTimeout(offline);
      if (availabilityRetry) clearTimeout(availabilityRetry);
      player.stop();
      await Promise.all([updates, availabilityReport]);
    },
  };
}

export type Speaker = ReturnType<typeof createSpeaker>;
