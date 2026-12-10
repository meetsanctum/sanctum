import type {
  AppContext,
  MediaActivity,
  MediaState,
} from "@meetsanctum/app-sdk";

import type { Player } from "@meetsanctum/apple-home-connect";

import { logText } from "./companion-link.js";
import { createPictures } from "./pictures.js";
import { activityOf, appOf, itemOf, mediaOf, takesOf } from "./playing.js";

// What an added box tells the core of what it plays, for a TV and a
// HomePod alike: changes gather a moment into one report, reports go one
// at a time, and one that says nothing new isn't sent, unless a command
// needs it to confirm. While the player is down the last state holds a
// while; on start, what it plays is unsaid until the player has opened or
// failed, so a restart fires no "stops playing".

/** The media capability's id on every box. */
export const mediaId = "media";

export type ReportTimings = {
  /** How long the last state holds while the player is down. */
  holdMs: number;
  /** How long a start waits to hear from the player. */
  settleMs: number;
  /** How long a new item's report waits for its picture. */
  pictureWaitMs: number;
  /** How long changes gather before a report. */
  gatherMs: number;
};

export function createReports(options: {
  ctx: AppContext;
  key: string;
  name: () => string;
  timings: ReportTimings;
  now: () => number;
  /** The player while it's open. */
  current: () => Player | null;
  /** Registers the box again before a report, where it's out of date. */
  beforeReport: () => Promise<void>;
  /** The state to report now, or null to say nothing yet. */
  compose: () => Promise<MediaState | null>;
}) {
  const { ctx, key, timings, now } = options;
  let stopped = false;
  let startedAt = now();
  let settled = false;
  let held: MediaState | null = null;
  let droppedAt: number | null = null;
  // What the last report said, and what its item was doing.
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

  // Wakes the report at a moment a hold or a wait ends, keeping the
  // earliest: its report sets any later one again.
  function wakeAt(at: number) {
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

  const pictures = createPictures({
    ctx,
    name: options.name,
    waitMs: timings.pictureWaitMs,
    now,
    current: options.current,
    schedule,
    wakeAt,
  });

  async function publish() {
    if (stopped) return;
    await options.beforeReport();
    if (stopped) return;
    const state = await options.compose();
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
        `Couldn't pass on ${logText(options.name())}: ` +
          logText(error instanceof Error ? error.message : String(error)),
      );
    }
  }

  return {
    /** A report soon, with whatever else changes meanwhile. */
    schedule,

    /** A report soon even if it says nothing new, to confirm a command. */
    again() {
      reportAgain = true;
      schedule();
    },

    /** Its registration changed, so the next report is sent whole. */
    registered() {
      reported = null;
    },

    /** It starts, so what it plays is unsaid for a while. */
    started() {
      startedAt = now();
    },

    /** The player opened or failed, so a start need wait no longer. */
    settled() {
      settled = true;
    },

    /** The player opened: nothing holds any more. */
    opened() {
      droppedAt = null;
    },

    /** The player dropped: its last state holds a while. */
    dropped() {
      if (held && droppedAt === null) droppedAt = now();
    },

    /** Nothing plays, as when the box sleeps: nothing holds. */
    forget() {
      held = null;
      before = null;
    },

    /**
     * While the player is down: the last state while it holds, nothing
     * while a start waits to hear from the player, else idle.
     */
    whileDown(): MediaState | null {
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
    },

    /**
     * What the open player plays, with its picture once it's here, as
     * `extend` completes it; null while a new item's picture is awaited.
     */
    async playing(
      open: Player,
      extend: (state: MediaState) => MediaState,
    ): Promise<MediaState | null> {
      // Read the track before awaiting its picture: artwork can take time to upload.
      const playing = open.playing;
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
      const state = extend({
        activity,
        app,
        media,
        ...(takes ? { takes } : {}),
      });
      before = { item, activity };
      held = state;
      return state;
    },

    /** Sends nothing more, and settles once the report under way is sent. */
    stop() {
      stopped = true;
      if (gather) clearTimeout(gather);
      if (wake) clearTimeout(wake.timer);
      return updates;
    },
  };
}

export type Reports = ReturnType<typeof createReports>;
