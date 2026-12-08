import {
  moodType,
  type AppContext,
  type DeviceEvent,
  type DeviceInfo,
  type MoodState,
} from "@meetsanctum/app-sdk";
import { eq, inArray } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";

import { allLightsInRoom, lightsInRoom } from "../targets.js";
import { smartNames } from "../words.js";
import { coloursOf } from "./colours.js";
import { activeMood } from "./light-states.js";
import { moodEntities } from "./schema.js";
import { lightsOf } from "./smart.js";
import { readMoods, type Mood } from "./store.js";

// What Moods brings to the home: an entity of the standard mood type for
// each mood, in the tile shape a room section draws, with whether the
// room's lights show it now and, as its input, what moods.runMood takes to
// run it. Which one they show is the rule Moods' pages use
// (light-states.ts): offline lights do not count, and when several moods
// match, none is active. One state serves every viewer: a smart mood's
// name comes in each language, which the core picks for each reader, and
// a custom mood's is the household's one string.

// One publication at a time, so a room read before a change never lands
// after one read since: a mood saved while its preview's lights still
// report, say.
let turn: Promise<unknown> = Promise.resolve();

function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = turn.then(work);
  turn = mine.catch(() => undefined);
  return mine;
}

// What the core took of each mood's entity, as this process published it,
// so a room's moods go out again only where they changed. It lives in
// memory: each write to an app's database waits for the disk, and on a
// slow one that held every tile a light's report changed for a second or
// more. Every start and resume publishes each mood again, so nothing is
// lost with it. One that didn't go out has none, and goes again.
const shown = new Map<string, MoodState>();

/**
 * Publishes the moods of these rooms as they stand now, those whose state
 * changed only, and takes out the entities of their moods that are gone.
 * Without rooms it publishes every mood again, in case the home missed
 * one, as on start. With `devices`, the home's devices as the caller holds
 * them, it asks the core for none: a room's lights each report as they
 * change, and reading every device for each report costs the core more
 * than the report did.
 */
export function publishMoods(
  ctx: AppContext,
  rooms?: readonly string[],
  devices?: readonly DeviceInfo[],
) {
  return inTurn(() => publishNow(ctx, rooms && [...new Set(rooms)], devices));
}

async function publishNow(
  ctx: AppContext,
  rooms?: readonly string[],
  held?: readonly DeviceInfo[],
) {
  if (rooms?.length === 0) return;
  const { db } = ctx.storage;
  const moods = rooms
    ? (await Promise.all(rooms.map((room) => readMoods(db, room)))).flat()
    : await readMoods(db);
  const tracked = await db
    .select()
    .from(moodEntities)
    .where(rooms && inArray(moodEntities.roomId, [...rooms]))
    .all();
  const roomOf = new Map(tracked.map((row) => [row.moodId, row.roomId]));

  if (moods.length > 0) {
    const devices = held ?? (await ctx.devices.list());
    for (const [roomId, own] of byRoom(moods)) {
      const inRoom = lightsInRoom(devices, roomId);
      const everyLight = allLightsInRoom(devices, roomId);
      const active = activeMood(
        own.map((mood) => ({ id: mood.id, lights: lightsOf(mood, inRoom) })),
        inRoom,
      );
      for (const [order, mood] of own.entries()) {
        const name =
          (mood.smart && smartNames(mood.smart.definition)) ?? mood.name;
        const state: MoodState = {
          placeId: roomId,
          icon: mood.icon,
          name,
          order,
          active: mood.id === active,
          input: { id: mood.id },
          ...coloursOf(mood, everyLight),
        };
        if (rooms && isDeepStrictEqual(shown.get(mood.id), state)) continue;
        // Track the key before it first goes out, so every entity that may
        // be in the home has a row to take it out by, after a restart too.
        // A mood keeps its room, so this writes once for each mood.
        if (roomOf.get(mood.id) !== roomId) {
          await db
            .insert(moodEntities)
            .values({ moodId: mood.id, roomId })
            .onConflictDoUpdate({
              target: moodEntities.moodId,
              set: { roomId },
            });
          roomOf.set(mood.id, roomId);
        }
        shown.delete(mood.id);
        await ctx.entities.publish({
          type: moodType.id,
          key: mood.id,
          name,
          state,
        });
        shown.set(mood.id, state);
      }
    }
  }

  const present = new Set(moods.map((mood) => mood.id));
  for (const { moodId } of tracked) {
    if (present.has(moodId)) continue;
    await ctx.entities.remove(moodId);
    await db.delete(moodEntities).where(eq(moodEntities.moodId, moodId));
    shown.delete(moodId);
  }
}

// readMoods gives each room's moods together, in their order.
function byRoom(moods: readonly Mood[]) {
  const rooms = new Map<string, Mood[]>();
  for (const mood of moods) {
    rooms.set(mood.roomId, [...(rooms.get(mood.roomId) ?? []), mood]);
  }
  return rooms;
}

const hasLight = (device: DeviceInfo) =>
  device.capabilities.some((capability) => capability.kind === "light");

/**
 * The rooms whose moods a device's event may change: the room a light is
 * in and the one it left. A light that comes, goes, changes, goes offline
 * or moves changes what its rooms' lights show.
 */
export function roomsOf(event: DeviceEvent): string[] {
  const seen = event.name === "device.changed" ? [event.before] : [];
  return [event.device, ...seen].flatMap((device) =>
    hasLight(device) && device.roomId ? [device.roomId] : [],
  );
}
