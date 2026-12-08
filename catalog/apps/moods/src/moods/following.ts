import type { AppContext, DeviceInfo } from "@meetsanctum/app-sdk";

import { publishMoods } from "./entities.js";

// Following the rooms' lights for their moods. A press switches each of a
// room's lights, and each reports, often more than once, so one press is a
// burst of device events. The core hands Moods its events one at a time and
// waits for each, so publishing the room's moods in each event's handler
// held the light that made a mood match behind every report before it.
// Instead an event only says which rooms changed, and a loop publishes
// every room heard of since its last pass, from the devices as the latest
// event left them: a burst ends in one or two publications.
//
// The loop runs from the start hook, which starts it, and handlers only
// wake it: work a handler set off would run under that event's delivery,
// which ends as the handler returns.

/** Publishes the moods of the rooms whose lights changed, one pass at a time. */
export function createMoodFollower(
  ctx: AppContext,
  devices: () => readonly DeviceInfo[],
) {
  const rooms = new Set<string>();
  let wake: (() => void) | undefined;
  let isPublishing = false;
  let isStopped = false;
  // Who waits until every room heard of so far is published.
  let waiting: (() => void)[] = [];

  function settle() {
    for (const done of waiting) done();
    waiting = [];
  }

  async function run() {
    while (!isStopped) {
      if (rooms.size === 0) {
        settle();
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = undefined;
        continue;
      }
      const changed = [...rooms];
      rooms.clear();
      isPublishing = true;
      try {
        await publishMoods(ctx, changed, devices());
      } catch (error) {
        // A mood that didn't go out goes again with its room's next change.
        if (!isStopped) {
          ctx.log(
            `could not publish the moods (${error instanceof Error ? error.message : String(error)})`,
          );
        }
      } finally {
        isPublishing = false;
      }
    }
    settle();
  }

  return {
    /** Starts the loop: from the start hook, under its context. */
    start() {
      void run();
    },
    /** These rooms' lights changed: their moods go out with the next pass. */
    heard(changed: readonly string[]) {
      if (isStopped || changed.length === 0) return;
      for (const room of changed) rooms.add(room);
      wake?.();
    },
    /** Resolves once every room heard of so far is published. */
    settled() {
      if (isStopped || (rooms.size === 0 && !isPublishing)) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => waiting.push(resolve));
    },
    stop() {
      isStopped = true;
      rooms.clear();
      wake?.();
    },
  };
}

export type MoodFollower = ReturnType<typeof createMoodFollower>;
