import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { Tile } from "@meetsanctum/ui-sdk";

import { motionWords } from "./motion-words";

// What motion sensors say, in words rather than a value: on a sensor's tile,
// in a room's line under its name and in Security's overview of each room.
// A place has motion while any of its motion sensors that answers sees it,
// and is quiet since the last of them went quiet, as the core's motion
// pieces read it (apps/core/src/devices/motion.ts). Offline sensors, and
// those yet to say anything, are left out. Their words are motion-words.*.ts': those that
// take a home clock are in its language.

const minute = 60_000;
const hour = 60 * minute;

/**
 * What a motion sensor, or a place, says while it answers: "Motion now",
 * or how long it has been quiet, short enough for a tile ("Quiet since
 * yesterday"), by the home clock. A sensor that has not said when it went
 * quiet, as before the core kept the time, says only "Quiet".
 */
export function motionText(
  clock: HomeClock,
  motion: boolean,
  changedAt: string | null,
  now: number,
) {
  const words = motionWords[clock.language];
  if (motion) return words.motionNow;
  const since = changedAt === null ? NaN : Date.parse(changedAt);
  if (Number.isNaN(since) || now - since < minute) return words.quiet;
  if (now - since < hour) {
    return words.quietForMinutes(Math.floor((now - since) / minute));
  }
  if (since >= clock.startOfDay(now)) {
    return words.quietSince(clock.timeText(since));
  }
  if (since >= clock.startOfDay(now, 1)) return words.quietSinceYesterday;
  return words.quietSince(clock.dayText(since));
}

/** The motion of the motion sensors among some tiles that answer and have said something. */
const answering = (tiles: readonly Tile[]) =>
  tiles.flatMap((tile) =>
    tile.kind === "motion" && tile.motion && !tile.disabled
      ? [tile.motion]
      : [],
  );

/**
 * A place's motion as its line says it, from its motion sensors' tiles:
 * "Motion now" while any sees it, otherwise quiet since the last of them
 * went quiet; null while none of them answers.
 */
export function placeMotionText(
  clock: HomeClock,
  tiles: readonly Tile[],
  now: number,
) {
  const sensors = answering(tiles);
  if (sensors.length === 0) return null;
  if (sensors.some((sensor) => sensor.motion)) {
    return motionWords[clock.language].motionNow;
  }
  const times = sensors.map((sensor) =>
    sensor.changedAt === null ? NaN : Date.parse(sensor.changedAt),
  );
  const last = times.some(Number.isNaN)
    ? null
    : new Date(Math.max(...times)).toISOString();
  return motionText(clock, false, last, now);
}
