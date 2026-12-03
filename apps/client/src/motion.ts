import type { Language, Places } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { Tile } from "@meetsanctum/ui-sdk";

import { motionWords } from "./motion-words";

// What motion sensors say, in words rather than a value: on a sensor's tile,
// in a room's line under its name and Presence's overview, and where in the
// home there is motion now, for its status. A place has motion while any of
// its motion sensors that answers sees it, and is quiet since the last of
// them went quiet, as the core's motion pieces read it
// (apps/core/src/devices/motion.ts). Offline sensors, and those yet to say
// anything, are left out. Their words are motion-words.*.ts': those that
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

/** Where in the home there is motion now. */
export type HomeMotion = {
  /** Whether any motion sensor answers. */
  answering: boolean;
  /** The rooms with motion, in the home's order. */
  rooms: string[];
  /** Whether a sensor in no room sees motion. */
  elsewhere: boolean;
};

export function homeMotion(
  tiles: readonly Tile[],
  places: Places | undefined,
): HomeMotion {
  const seeing = (tile: Tile) =>
    tile.kind === "motion" && !tile.disabled && tile.motion?.motion === true;
  return {
    answering: answering(tiles).length > 0,
    rooms: (places?.rooms ?? [])
      .filter((room) =>
        tiles.some((tile) => tile.roomId === room.id && seeing(tile)),
      )
      .map((room) => room.name),
    elsewhere: tiles.some((tile) => tile.roomId === null && seeing(tile)),
  };
}

/**
 * Where there is motion now, as the home's status says it: "Office",
 * "Office and Hall", "3 rooms" or "Quiet". Motion from a sensor in no
 * room counts only while no room has any, as "Motion now". The sidebar,
 * narrower, names one room at most and counts from two ("2 rooms").
 */
export function motionWhere(
  language: Language,
  motion: HomeMotion,
  roomsNamed: 1 | 2 = 2,
) {
  const words = motionWords[language];
  const { rooms } = motion;
  if (rooms.length === 0) {
    return motion.elsewhere ? words.motionNow : words.quiet;
  }
  if (rooms.length === 1) return rooms[0]!;
  if (rooms.length === 2 && roomsNamed === 2) {
    return words.twoRooms(rooms[0]!, rooms[1]!);
  }
  return words.rooms(rooms.length);
}
