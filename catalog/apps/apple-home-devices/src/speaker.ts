import {
  ActionError,
  mediaPlaybacks,
  type AppContext,
  type DeviceRegistration,
  type MediaCommand,
  type MediaState,
} from "@meetsanctum/app-sdk";

import type { Player, PlayerRequest } from "@meetsanctum/apple-home-connect";

import type { Boxes, PlayerEndpoint } from "./boxes.js";
import { logText } from "./companion-link.js";
import {
  createPlayerLink,
  type PlayerLink,
  type PlayerTimings,
} from "./player-link.js";
import { checkPlayback } from "./playing.js";
import { createReports, mediaId, type ReportTimings } from "./reports.js";

// One added HomePod: its player connection, which it pairs afresh without a
// code on each open, for what plays, playback and its volume. A HomePod has
// no power to turn and no sleep that ends the session, so the player is
// always wanted; while it's open the HomePod is online, and after a while
// without it, offline. What it plays comes as the HomePod means it: the
// library reads its reports.

export type SpeakerTimings = PlayerTimings &
  ReportTimings & {
    /** How long without the player before the HomePod is offline. */
    offlineMs: number;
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
  let desiredOnline: boolean | null = null;
  let reportedOnline: boolean | null = null;
  let availabilityReport: Promise<void> | null = null;
  let availabilityRetry: NodeJS.Timeout | null = null;
  let offline: NodeJS.Timeout | null = null;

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
        if (open || player.failed) reports.settled();
        if (open) {
          reports.opened();
          if (offline) clearTimeout(offline);
          offline = null;
          say(true);
        } else {
          goingOffline();
          reports.dropped();
        }
        reports.schedule();
      },
      // Without keys, its pairing is never lost.
      lost() {},
      log: (message) => ctx.log(message),
    },
  });

  const reports = createReports({
    ctx,
    key,
    name: () => speaker.name,
    timings,
    now,
    current: () => player.player,
    async beforeReport() {
      if (upToDate) return;
      await register();
      upToDate = true;
    },
    compose,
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
      reports.registered();
    } catch (error) {
      ctx.log(
        `Couldn't update ${logText(speaker.name)}: ` +
          logText(error instanceof Error ? error.message : String(error)),
      );
    }
  }

  async function compose(): Promise<MediaState | null> {
    const open = player.player;
    if (!open) return reports.whileDown();
    // The session is the track's, read with it; the volume is read as the
    // report goes, after any picture is in.
    const group = open.group;
    return reports.playing(open, (state) => ({
      ...state,
      ...(group === null ? {} : { group }),
      ...(open.volume === null ? {} : { volume: Math.round(open.volume) }),
    }));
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
      reports.started();
      goingOffline();
      player.start(null, at, opened);
      reports.schedule();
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
          reports.again();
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
          reports.again();
          return;
        }
        checkPlayback(open, playing ? "play" : "pause", speaker.name);
        await open.send(playing ? "play" : "pause");
        if (playing && state === "playing") reports.again();
        return;
      }
      if ("playback" in command) return playback(command.playback);
      if ("position" in command) return playback("seek", command.position);
      throw new ActionError("not_found", "It takes no such command");
    },

    async stop() {
      stopped = true;
      const reported = reports.stop();
      if (offline) clearTimeout(offline);
      if (availabilityRetry) clearTimeout(availabilityRetry);
      player.stop();
      await Promise.all([reported, availabilityReport]);
    },
  };
}

export type Speaker = ReturnType<typeof createSpeaker>;
