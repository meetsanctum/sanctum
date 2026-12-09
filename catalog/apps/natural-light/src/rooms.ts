import {
  ActionError,
  defineEntityType,
  isActionError,
  localizedSchema,
  tileColour,
  turnOnType,
  type AppContext,
  type CapabilityInfo,
  type DeviceInfo,
  type TurnOn,
} from "@meetsanctum/app-sdk";
import { eq } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import {
  followed,
  followedRow,
  followOptionsFor,
  homeSun,
  pauseOf,
  lookFor,
  publish,
  takesColorTemperature,
  type FollowOptions,
  type RunForLight,
  type Timing,
} from "./lights.js";
import {
  brightnessPercent,
  colorTemperatureKelvin,
  kelvinToMired,
  type CurveSettings,
  type SunDay,
} from "./curve.js";
import { followedLights, roomButtons, type Look } from "./schema.js";
import type { HomeSun } from "./sun.js";
import { targetKey } from "./target.js";
import { inEachLanguage } from "./words.js";

// Natural Light's button is the first tile of the room's row, before its
// moods, on its page and on Home. The shell draws its sun icon and name from a
// `naturalLight.room` entity for each room where a light follows. It shows
// only while the app is on and the home has a location.
//
// It is White while every light in the room that is on follows the curve,
// neither paused nor dimmed, and at least one is on; lights that are off
// don't count, but a light that is on and doesn't follow does. Natural Light
// is a look, as a mood is, so a press never switches the room off: it brings
// the room to natural light, every light that follows on at the curve, any
// pause or dim ended, and every other light that is on off, so the room looks
// the same after every press. Leaving natural light is choosing a mood or
// switching the room off. Offline lights are left alone and don't count.
//
// Each such room also has natural light's rule for turning it on, a
// standard lights.turnOn ranked as a look: every light that follows comes
// on, at the look natural light holds for it while it is off, and every
// other light stays off. The core goes by it unless the household chose
// something firmer for the room, such as a scheduled mood, and before what
// was on when the room went dark.

export const roomState = z.object({
  placeId: z.string(),
  icon: z.enum(["sun"]),
  // In each language: the core gives each screen its own.
  name: localizedSchema(z.string()),
  order: z.number().int().min(0),
  active: z.boolean(),
  input: z.object({ placeId: z.string() }),
  // The colour its lights have now, which the tile glows in, and whether
  // they are at 20% or less.
  colours: z.array(tileColour).max(1).optional(),
  dim: z.boolean().optional(),
});
export type RoomState = z.infer<typeof roomState>;

/** What the button glows in: the colour and brightness of the curve now. */
export type RoomLook = Pick<RoomState, "colours" | "dim">;

/**
 * The curve's colour now, by 100 K, so the button changes only when its
 * colour does, and whether its brightness is 20% or less.
 */
export function curveLook(
  curve: CurveSettings,
  sun: SunDay,
  now: Date,
): RoomLook {
  const kelvin =
    Math.round(colorTemperatureKelvin(curve, sun, now) / 100) * 100;
  const isDim = brightnessPercent(curve, sun, now) <= 20;
  return {
    colours: [{ colorTemperature: kelvinToMired(kelvin) }],
    ...(isDim ? { dim: true } : {}),
  };
}

export const roomType = defineEntityType({
  id: "naturalLight.room",
  title: inEachLanguage((words) => words.roomType),
  state: roomState,
});

/** A room button's key. Targets' keys have a slash, so none is one. */
export const roomKey = (placeId: string) => `room:${placeId}`;

/** A room's rule for turning it on, by its own key. */
export const turnOnKey = (placeId: string) => `turn-on:${placeId}`;

type Followed = typeof followedLights.$inferSelect;
type RoomLight = {
  device: DeviceInfo;
  capability: Extract<CapabilityInfo, { kind: "light" }>;
};

const keyOf = (light: RoomLight) =>
  targetKey(light.device.id, light.capability.id);

/** A room's lights that answer. */
function lightsIn(devices: readonly DeviceInfo[], placeId: string) {
  return devices.flatMap((device) =>
    device.roomId === placeId && device.availability !== "offline"
      ? device.capabilities.flatMap((capability) =>
          capability.kind === "light" ? [{ device, capability }] : [],
        )
      : [],
  );
}

/** A room's button, or none for a room where no light follows. */
export function roomStateOf(
  placeId: string,
  devices: readonly DeviceInfo[],
  rows: ReadonlyMap<string, Followed>,
  appId: string,
  look: RoomLook = {},
): RoomState | null {
  const follows = (light: RoomLight) =>
    takesColorTemperature(light.capability) && rows.has(keyOf(light));
  const all = devices.flatMap((device) =>
    device.roomId === placeId
      ? device.capabilities.flatMap((capability) =>
          capability.kind === "light" ? [{ device, capability }] : [],
        )
      : [],
  );
  if (!all.some(follows)) return null;
  const on = lightsIn(devices, placeId).filter(
    (light) => light.capability.state?.on === true,
  );
  const active =
    on.length > 0 &&
    on.every(
      (light) =>
        follows(light) &&
        pauseOf(rows.get(keyOf(light))!, light.capability, appId) === "none",
    );
  return {
    placeId,
    icon: "sun",
    name: inEachLanguage((words) => words.name),
    order: 0,
    active,
    input: { placeId },
    ...look,
  };
}

/** Natural Light's rule for turning a room with a button on. */
export function turnOnOf(
  placeId: string,
  devices: readonly DeviceInfo[],
  rows: ReadonlyMap<string, Followed>,
): TurnOn {
  const lights = devices.flatMap((device) =>
    device.roomId === placeId
      ? device.capabilities.flatMap((capability) =>
          capability.kind === "light" ? [{ device, capability }] : [],
        )
      : [],
  );
  return {
    placeId,
    lights: lights.map((light) => ({
      device: light.device.id,
      capability: light.capability.id,
      state: {
        on: takesColorTemperature(light.capability) && rows.has(keyOf(light)),
      },
    })),
    until: null,
    rank: "look",
  };
}

// The rows a press is writing, as it will leave them, from its lights'
// commands until it has written them: its button goes out first, and any
// button worked out meanwhile reads them as the press leaves them.
const pressing = new Map<string, Followed>();

async function rowsOf(ctx: AppContext) {
  const rows = new Map(
    (await ctx.storage.db.select().from(followedLights)).map((row) => [
      targetKey(row.deviceId, row.capabilityId),
      row,
    ]),
  );
  for (const [key, row] of pressing) {
    if (rows.has(key)) rows.set(key, row);
  }
  return rows;
}

/**
 * Which rooms a publication is for, all of them without `rooms`. `waits`
 * leaves a room as it is, asked as the publication reads the lights and as
 * each room's turn comes, since what a room waits for may begin while the
 * publication waits its own turn, and end while it publishes another room.
 */
type PublishedRooms = {
  rooms?: readonly (string | null)[];
  always?: boolean;
  waits?: (placeId: string) => boolean;
};

// The rooms a publication leaves as they are: those that wait as it reads
// the lights, since what it then reads of them is from before what they
// wait for even once that is over, and those that wait as their turn comes.
function leftWaiting(waits: PublishedRooms["waits"], rooms: Iterable<string>) {
  const asRead = new Set([...rooms].filter((room) => waits?.(room)));
  return (room: string) => asRead.has(room) || waits?.(room) === true;
}

// One publication at a time, so a button worked out before a change never
// lands after one worked out since.
let turn: Promise<unknown> = Promise.resolve();

// What the core took of each room's button and rule for turning it on, as
// this process published them, so each goes out again only when it
// changes. They live in memory: each write to an app's database waits for
// the disk, and on a slow one a button that wrote its state around each
// publication went out seconds after its lights changed. Every start
// publishes each room again, so nothing is lost with them. One that didn't
// go out has none, and goes again with the next publication of its room.
const shown = new Map<string, { button?: RoomState; turnOn?: TurnOn }>();

/** Forgets what went out before: for a start, which publishes every room. */
export function forgetShownRooms() {
  shown.clear();
}

function shownIn(placeId: string) {
  let room = shown.get(placeId);
  if (!room) {
    room = {};
    shown.set(placeId, room);
  }
  return room;
}

/**
 * Publishes these rooms' buttons and rules for turning them on as they stand
 * now, those that changed only, and takes out those that are none any more.
 * Without rooms it does every room with a light and every room it published
 * a button for, and with `always` it publishes each again whether or not it
 * changed, as on start.
 */
export function publishRooms(
  ctx: AppContext,
  timing: Timing,
  which?: PublishedRooms,
) {
  const mine = turn.then(() => publishNow(ctx, timing, which ?? {}));
  turn = mine.catch(() => undefined);
  return mine;
}

async function publishNow(
  ctx: AppContext,
  timing: Timing,
  which: PublishedRooms,
) {
  const { db } = ctx.storage;
  const rooms = which.rooms?.filter((room): room is string => room !== null);
  if (rooms?.length === 0) return;
  const recorded = new Set(
    (await db.select({ placeId: roomButtons.placeId }).from(roomButtons)).map(
      (row) => row.placeId,
    ),
  );
  const isLeft = leftWaiting(which.waits, rooms ?? recorded);
  const devices = await ctx.devices.list();
  // A call may have waited for a light or another publication while the
  // household switched natural light off. Publish what stands now.
  const options = await followOptionsFor(ctx, timing);
  const now = options.now();
  const sun = options.isOn ? await homeSun(ctx, options.curve, now) : null;
  const shows = sun !== null;
  const look = sun ? curveLook(options.curve, sun, now) : {};
  const rows = shows ? await rowsOf(ctx) : new Map<string, Followed>();
  const wanted = rooms ?? [
    ...new Set([
      ...devices.flatMap((device) => (device.roomId ? [device.roomId] : [])),
      ...recorded,
    ]),
  ];
  for (const placeId of new Set(wanted)) {
    if (isLeft(placeId)) continue;
    const state = shows
      ? roomStateOf(placeId, devices, rows, ctx.appId, look)
      : null;
    if (!state) {
      if (!recorded.has(placeId)) continue;
      shown.delete(placeId);
      await ctx.entities.remove(roomKey(placeId));
      await ctx.entities.remove(turnOnKey(placeId));
      await db.delete(roomButtons).where(eq(roomButtons.placeId, placeId));
      recorded.delete(placeId);
      continue;
    }
    const turnOn = turnOnOf(placeId, devices, rows);
    const kept = shown.get(placeId);
    const isButtonKept =
      !which.always && isDeepStrictEqual(kept?.button, state);
    const isTurnOnKept =
      !which.always && isDeepStrictEqual(kept?.turnOn, turnOn);
    if (isButtonKept && isTurnOnKept) continue;
    // Recorded before its entities first go out, so every room that may
    // have them in the home has a row to take them out by, after a restart
    // too. A room keeps its row while it has a button, so this writes once.
    if (!recorded.has(placeId)) {
      await db.insert(roomButtons).values({ placeId }).onConflictDoNothing();
      recorded.add(placeId);
    }
    if (!isButtonKept) await publishButton(ctx, state);
    if (!isTurnOnKept) {
      delete shownIn(placeId).turnOn;
      await ctx.entities.publish({
        type: turnOnType.id,
        key: turnOnKey(placeId),
        name: inEachLanguage((words) => words.name),
        state: turnOn,
      });
      shownIn(placeId).turnOn = turnOn;
    }
  }
}

// A room's button, out and then kept as it went.
async function publishButton(ctx: AppContext, state: RoomState) {
  delete shownIn(state.placeId).button;
  await ctx.entities.publish({
    type: roomType.id,
    key: roomKey(state.placeId),
    name: inEachLanguage((words) => words.name),
    state,
  });
  shownIn(state.placeId).button = state;
}

/**
 * Publishes again the buttons of these rooms that are out, White or not as
 * their lights stand now, and nothing else: it adds and takes out no button
 * and leaves the rules for turning on, which publishRooms does. It asks the
 * core only for the lights, so a button follows its room's lights closely
 * while each light is still being set. `waits` leaves a room as it is, as
 * for publishRooms.
 *
 * `held` gives the devices as the caller holds them, or none where it holds
 * none. They decide only whether the core is asked at all: a room's lights
 * each change several times as the room is switched, and nearly every such
 * change leaves its button as it is. Where the held devices leave every
 * button as it went out, nothing is asked and nothing published; otherwise
 * the lights are read from the core as ever, and only what it says is
 * published.
 */
export function publishButtons(
  ctx: AppContext,
  rooms: readonly string[],
  waits?: (placeId: string) => boolean,
  held?: () => readonly DeviceInfo[] | null,
) {
  const mine = turn.then(() => publishButtonsNow(ctx, rooms, waits, held));
  turn = mine.catch(() => undefined);
  return mine;
}

async function publishButtonsNow(
  ctx: AppContext,
  rooms: readonly string[],
  waits?: (placeId: string) => boolean,
  held?: () => readonly DeviceInfo[] | null,
) {
  // One that didn't go out, or is on its way out, has none here, and
  // publishRooms tries it again.
  const out = rooms.flatMap((placeId) => {
    const button = shown.get(placeId)?.button;
    return button ? [{ placeId, button }] : [];
  });
  if (out.length === 0) return;
  // Read in this publication's turn, so they are the devices as its turn
  // finds them.
  const heldNow = held?.();
  if (heldNow) {
    const rows = await rowsOf(ctx);
    const isAsShown = out.every((kept) => {
      const state = roomStateOf(
        kept.placeId,
        heldNow,
        rows,
        ctx.appId,
        lookOf(kept.button),
      );
      return !state || isDeepStrictEqual(kept.button, state);
    });
    if (isAsShown) return;
  }
  const isLeft = leftWaiting(
    waits,
    out.map((kept) => kept.placeId),
  );
  const devices = await ctx.devices.list();
  const rows = await rowsOf(ctx);
  for (const kept of out) {
    if (isLeft(kept.placeId)) continue;
    const state = roomStateOf(
      kept.placeId,
      devices,
      rows,
      ctx.appId,
      lookOf(kept.button),
    );
    if (!state || isDeepStrictEqual(kept.button, state)) continue;
    await publishButton(ctx, state);
  }
}

/**
 * Publishes a pressed room's button as its lights stand once they took the
 * press's commands, with the curve's look now, if it is out and changed.
 * `waits` leaves it as it is, as for publishRooms.
 */
function publishPressed(
  ctx: AppContext,
  placeId: string,
  look: RoomLook,
  waits?: (placeId: string) => boolean,
) {
  const mine = turn.then(async () => {
    const kept = shown.get(placeId)?.button;
    if (!kept || waits?.(placeId)) return;
    const devices = await ctx.devices.list();
    if (waits?.(placeId)) return;
    const rows = await rowsOf(ctx);
    const state = roomStateOf(placeId, devices, rows, ctx.appId, look);
    if (!state || isDeepStrictEqual(kept, state)) return;
    await publishButton(ctx, state);
  });
  turn = mine.catch(() => undefined);
  return mine;
}

// The look a button went out with, which a change in its lights keeps: the
// curve's colour moves with publishRooms and room presses.
function lookOf(button: RoomState): RoomLook {
  return {
    ...(button.colours ? { colours: button.colours } : {}),
    ...(button.dim ? { dim: button.dim } : {}),
  };
}

/** A light the press could not reach, which the shell fails on its tile. */
export type Failed = { device: string; capability: string };

const describe = (error: unknown) =>
  isActionError(error)
    ? error.code
    : error instanceof Error
      ? error.message
      : String(error);

// How long a press waits for its button to go out before it writes its
// rows anyway: the button's turn may be behind other publications.
const buttonWaitMs = 1000;

// Bringing a room to natural light needs it to be available, even if the
// room's tile is still on screen after its settings changed.
async function requireRoomSun(
  ctx: AppContext,
  options: FollowOptions,
  now: Date,
) {
  if (!options.isOn) {
    throw new ActionError("conflict", "Natural Light is switched off");
  }
  const sun = await homeSun(ctx, options.curve, now);
  if (!sun) {
    throw new ActionError(
      "conflict",
      "Natural Light waits for the home's location",
    );
  }
  return sun;
}

// What a light took of a press: whether its command failed, and the row
// and look of one that follows, set to the curve.
type Taken =
  | { failed: Failed; error: unknown }
  | { failed?: undefined; row?: Followed; light: RoomLight; look?: Look };

/**
 * Brings the room to natural light: every light that follows on at the
 * curve, its pause or dim ended, and every other light that is on off.
 *
 * It reaches every light of the room at once, as the room's button for all
 * its lights does, so the room changes in one step rather than light by
 * light, and each light takes its own turn (runForLight), which it keeps
 * until the press has written its row. Once every light took its command
 * or failed, the button goes out, worked out from the rows as the press
 * leaves them, and only then are the rows written, all in one commit: each
 * commit waits for the disk, and on a slow one the button waited seconds
 * behind them. `waits` holds the button, as for publishRooms; the press's
 * own publication of the room publishes it later.
 */
export async function bringRoom(
  ctx: AppContext,
  options: FollowOptions,
  runForLight: RunForLight,
  placeId: string,
  waits?: (placeId: string) => boolean,
): Promise<Failed[]> {
  const now = options.now();
  const sun = await requireRoomSun(ctx, options, now);
  const lights = lightsIn(await ctx.devices.list(), placeId);
  const rows = await rowsOf(ctx);
  if (
    !lights.some(
      (light) =>
        takesColorTemperature(light.capability) && rows.has(keyOf(light)),
    )
  ) {
    throw new ActionError("conflict", "No reachable light follows in the room");
  }

  let letGo = () => {};
  const isDone = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  // Every light's turn asked for at once, before anything is awaited, so
  // two presses take the lights in the same order.
  const turns = lights.map((light) => {
    let took: (taken: Taken) => void = () => {};
    const taken = new Promise<Taken>((resolve) => {
      took = resolve;
    });
    const held = runForLight(light.device.id, light.capability.id, async () => {
      try {
        took(await commandFor(ctx, options, sun, now, light));
      } catch (error) {
        took({
          failed: { device: light.device.id, capability: light.capability.id },
          error,
        });
      }
      await isDone;
    });
    return { taken, held };
  });

  try {
    const taken = await Promise.all(turns.map((each) => each.taken));
    const failed: Failed[] = [];
    const set: { light: RoomLight; row: Followed; look: Look }[] = [];
    for (const each of taken) {
      if (each.failed) {
        const name =
          lights.find((light) => light.device.id === each.failed.device)?.device
            .name ?? each.failed.device;
        ctx.log(`could not set ${name} (${describe(each.error)})`);
        failed.push(each.failed);
      } else if (each.row && each.look) {
        set.push({ light: each.light, row: each.row, look: each.look });
      }
    }
    const after = {
      since: now,
      pausedAt: null,
      dimmedAt: null,
      appliedAt: now,
    };
    const pressed = set.map(({ light, row, look }) => {
      const key = keyOf(light);
      const left = { ...row, ...after, applied: look };
      pressing.set(key, left);
      return { key, left };
    });
    try {
      await showPressed(
        ctx,
        placeId,
        curveLook(options.curve, sun, now),
        waits,
      );
      const isWritten = await writeRows(ctx, set, after);
      if (!isWritten) return failed;
    } finally {
      for (const { key, left } of pressed) {
        if (pressing.get(key) === left) pressing.delete(key);
      }
    }
    for (const { light, look } of set) {
      try {
        await publish(ctx, light, {
          device: light.device.id,
          capability: light.capability.id,
          status: "following",
          colorTemperature: look.colorTemperature,
          brightness: look.brightness ?? null,
        });
      } catch (error) {
        ctx.log(`could not set ${light.device.name} (${describe(error)})`);
        failed.push({
          device: light.device.id,
          capability: light.capability.id,
        });
      }
    }
    return failed;
  } finally {
    letGo();
    await Promise.all(turns.map((each) => each.held));
  }
}

// One light's command for a press, in its turn: on at the curve for a light
// that follows, with its row read again now, off for any other that is on.
async function commandFor(
  ctx: AppContext,
  options: FollowOptions,
  sun: HomeSun,
  now: Date,
  light: RoomLight,
): Promise<Taken> {
  const { device, capability } = light;
  const row = await followedRow(ctx, device.id, capability.id);
  const look =
    row && takesColorTemperature(capability)
      ? lookFor(options.curve, sun, capability, now)
      : null;
  if (!row || !look) {
    if (capability.state?.on === true) {
      await ctx.devices.command({
        device: device.id,
        capability: capability.id,
        command: { on: false },
      });
    }
    return { light };
  }
  await ctx.devices.command({
    device: device.id,
    capability: capability.id,
    command: { on: true, ...look },
  });
  return { light, row, look };
}

// The pressed room's button, waited for a while at most; one that fails or
// is still waiting is published again with the room after the press.
async function showPressed(
  ctx: AppContext,
  placeId: string,
  look: RoomLook,
  waits?: (placeId: string) => boolean,
) {
  const shown = publishPressed(ctx, placeId, look, waits).catch((error) => {
    ctx.log(`could not publish the room's button (${describe(error)})`);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    shown,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, buttonWaitMs);
    }),
  ]);
  clearTimeout(timer);
}

// Every row the press set, in one commit. Lights it couldn't write keep
// their targets until the next check follows them.
async function writeRows(
  ctx: AppContext,
  set: readonly { light: RoomLight; look: Look }[],
  after: Pick<Followed, "since" | "pausedAt" | "dimmedAt" | "appliedAt">,
) {
  if (set.length === 0) return true;
  try {
    await ctx.storage.db.transaction(async (tx) => {
      for (const { light, look } of set) {
        await tx
          .update(followedLights)
          .set({ ...after, applied: look })
          .where(followed(light.device.id, light.capability.id));
      }
    });
    return true;
  } catch (error) {
    ctx.log(`could not write the room's lights (${describe(error)})`);
    return false;
  }
}
