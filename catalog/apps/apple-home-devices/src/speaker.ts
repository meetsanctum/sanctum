import {
  ActionError,
  mediaPlaybacks,
  type AppContext,
  type DeviceRegistration,
  type MediaActivity,
  type MediaCommand,
  type MediaState,
} from "@meetsanctum/app-sdk";

import type {
  Boxes,
  Player,
  PlayerEndpoint,
  PlayerRequest,
  Playing,
} from "./boxes.js";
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
// without it, offline.
//
// What a HomePod says needs smoothing in three places. A new track passes
// through a short Paused before it plays: a pause within a few seconds of a
// new item while playing is taken as playing until that while is over. Its
// words come half updated at first, with the last track's place and length,
// which are left out until it says its own. If a paused item still reports
// the last playing position, count on from that to when the pause was heard.
// Then keep that position until the HomePod reports a fresh one.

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
  /** How long after a new item a pause is taken as the track changing. */
  trackChangeMs: number;
};

export const defaultSpeakerTimings = {
  offlineMs: 30_000,
  holdMs: 30_000,
  settleMs: 10_000,
  pictureWaitMs: 1_500,
  gatherMs: 300,
  commandWaitMs: 5_000,
  trackChangeMs: 3_000,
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
  // The item it plays, when it became the one, and where it was while it
  // played, for the smoothings above.
  type Times = Pick<Playing, "position" | "positionAt" | "duration">;
  let current: {
    item: string;
    since: number;
    playing: boolean;
    before: Times | null;
    times: Times | null;
  } | null = null;
  let lastPlayed: { item: string; position: number; at: number } | null = null;
  let paused: {
    item: string;
    at: number;
    position: number;
    sampleAt: number;
  } | null = null;
  let resumedAt: number | null = null;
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

  // What it plays, as the HomePod means it.
  function smoothed(said: Playing, item: string): Playing {
    const at = now();
    let playing = said;
    if (current?.item !== item) {
      current = {
        item,
        since: at,
        playing: current?.playing ?? false,
        // The last item's place and length, which a new one first repeats.
        before: current?.times ?? null,
        times: null,
      };
    }
    const times = {
      position: said.position,
      positionAt: said.positionAt,
      duration: said.duration,
    };
    if (
      times.position !== undefined &&
      current.before?.position === times.position &&
      current.before.positionAt === times.positionAt &&
      current.before.duration === times.duration
    ) {
      const { position: _p, positionAt: _at, duration: _d, ...rest } = said;
      playing = rest;
    } else {
      current.before = null;
      current.times = times;
    }
    if (playing.state === "playing") {
      current.playing = true;
      // Played again, it first says the place from before the pause, and
      // the right one a few seconds later: until then, it goes on from where
      // it paused.
      const stale =
        paused?.item === item &&
        (playing.positionAt === undefined || playing.positionAt < paused.at);
      if (paused && stale) {
        resumedAt ??= at;
        return { ...playing, position: paused.position, positionAt: resumedAt };
      }
      paused = null;
      resumedAt = null;
      if (playing.position !== undefined && playing.positionAt !== undefined) {
        lastPlayed = {
          item,
          position: playing.position,
          at: playing.positionAt,
        };
      }
      return playing;
    }
    resumedAt = null;
    if (playing.state !== "paused") {
      current.playing = false;
      paused = null;
      return playing;
    }
    // A pause just after a new item, while it was playing: a track change.
    const changingUntil = current.since + timings.trackChangeMs;
    if (current.playing && at < changingUntil) {
      wakeAt(changingUntil);
      return { ...playing, state: "playing" };
    }
    current.playing = false;
    if (lastPlayed?.item !== item) return playing;
    const sampleAt = paused?.item === item ? paused.sampleAt : lastPlayed.at;
    if (
      playing.position !== undefined &&
      playing.positionAt !== undefined &&
      playing.positionAt > sampleAt
    ) {
      paused = {
        item,
        at: playing.positionAt,
        position: playing.position,
        sampleAt: playing.positionAt,
      };
    } else if (paused?.item !== item) {
      const position = lastPlayed.position + (at - lastPlayed.at) / 1000;
      paused = {
        item,
        at,
        sampleAt,
        position:
          playing.duration === undefined
            ? position
            : Math.min(position, playing.duration),
      };
    }
    return { ...playing, position: paused.position, positionAt: paused.at };
  }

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
    const item = itemOf(open.playing);
    const playing = smoothed(open.playing, item);
    const activity = activityOf(playing.state, item, before);
    const app = activity === "idle" ? null : appOf(playing);
    let media = activity === "idle" ? null : mediaOf(playing, now());
    const takes = activity === "idle" ? null : takesOf(open);
    if (
      activity !== "idle" &&
      (media || (playing.live && playing.artwork === true))
    ) {
      const picture = await pictures.pictureFor(open, playing, item);
      if (picture === "wait") return null;
      if (picture) media = { ...media, artwork: picture };
    }
    const volume =
      open.volume === null ? {} : { volume: Math.round(open.volume) };
    const state: MediaState = {
      activity,
      app,
      media,
      ...(takes ? { takes } : {}),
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
        if (open.playing.state === (playing ? "playing" : "paused")) {
          reportAgain = true;
          schedule();
          return;
        }
        checkPlayback(open, playing ? "play" : "pause", speaker.name);
        await open.send(playing ? "play" : "pause");
        return;
      }
      if ("playback" in command) return playback(command.playback);
      if ("position" in command) return playback("seek", command.position);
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
