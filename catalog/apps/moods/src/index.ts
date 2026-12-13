import {
  defineApp,
  defineDevicePage,
  defineRoomSection,
  moodType,
  turnOnType,
  type AppContext,
  type DeviceEvent,
  type DeviceInfo,
} from "@meetsanctum/app-sdk";
import { isDeepStrictEqual } from "node:util";

import { moodActions, runMood } from "./moods/actions.js";
import { publishMoods, roomsOf } from "./moods/entities.js";
import { createMoodFollower, type MoodFollower } from "./moods/following.js";
import { smartMoodActions } from "./moods/smart-actions.js";
import { keepRoomMoods, removeRoomMoods } from "./moods/store.js";
import { slotMotion, followMotionLights, forgetMotion } from "./motion/slot.js";
import { motionActions } from "./motion/actions.js";
import {
  keepRoomMotion,
  removeRoomMotion,
  syncMotion,
} from "./motion/motion.js";
import { readsLightLevel } from "./motion/room-motion.js";
import { pressActions } from "./presses/actions.js";
import { buttonOf, syncPresses } from "./presses/presses.js";
import { scheduleActions } from "./schedules/actions.js";
import { syncJobs } from "./schedules/jobs.js";
import { createSnapshots, type Snapshots } from "./schedules/snapshots.js";
import {
  keepRoomSchedules,
  removeRoomSchedules,
  replaceSnapshot,
} from "./schedules/store.js";
import { publishTurnOn } from "./schedules/turn-on.js";
import { lightsInRoom } from "./targets.js";
import { inEachLanguage } from "./words.js";

// Moods: the moods that set a room's lights, in its own database. The
// devices, places and the pages that show them are the core's and the
// shell's. It publishes each mood as an entity of the standard mood type,
// with whether the room's lights show it, following the lights to keep that
// current, and the shell draws them in each room's row as Moods' room
// section, where a tap runs the mood with runMood: the action that runs
// its mood entities, for whoever reads them. A room's moods go with it: when the core deletes it while
// Moods runs, and when Moods starts for one deleted while it did not.
// Workflows may run its moods; the core's own lights pieces switch a place's
// lights and ask whether they are on. It says what each press of a remote
// does, on the Presses page it adds to a remote's detail, and keeps a
// workflow for each choice (presses/). Each room has a schedule of its
// moods, which its jobs run, and a rule for what turning its lights on
// brings, which it publishes as the room's lights.turnOn for the core's
// lights switch, from the snapshot it takes as the room goes dark
// (schedules/). A room may turn its lights on with motion and off with no
// motion, which Moods keeps as a workflow each from the core's motion pieces
// (motion/). Its UI is in ./ui, which opens in frames the core serves. Its
// words, in English and German, are in its words modules (words.ts).

// What its start keeps of the home, which a resume catches up.
let running:
  | {
      snapshots: Snapshots;
      snapshotDevices: Map<string, DeviceInfo>;
      follower: MoodFollower;
    }
  | undefined;

/** Resolves once the moods of every room whose lights changed so far are published. */
export async function moodsPublished() {
  await running?.follower.settled();
}

export default defineApp({
  id: "sanctum.moods",
  name: inEachLanguage((words) => words.name),
  version: "0.17.0",
  core: "^2.4.0",
  summary: inEachLanguage((words) => words.summary),
  icon: { glyph: "swatch-book", color: "ember" },
  // The app overview opens main, every room, which opens room, the room's
  // moods, schedule and turning on, which opens the mood editor and the
  // editor of a scheduled mood.
  pages: ["main", "room", "mood", "scheduled"],
  // Controlling a kind includes reading it. Rooms and their lights are what
  // moods are; the rest serve presses and motion. Presses start on, so a
  // remote switches its room's lights from its first press; motion and light
  // levels are asked for where they are turned on.
  permissions: [
    {
      id: "places.read",
      reason: inEachLanguage((words) => words.reasons.places),
      needed: true,
    },
    {
      id: "devices.control:light",
      reason: inEachLanguage((words) => words.reasons.lights),
      needed: true,
    },
    {
      id: "devices.read:button",
      reason: inEachLanguage((words) => words.reasons.presses),
      startsOn: true,
      asked: inEachLanguage((words) => words.reasons.pressesAsked),
    },
    {
      id: "devices.read:motion",
      reason: inEachLanguage((words) => words.reasons.motion),
      asked: inEachLanguage((words) => words.reasons.motionAsked),
    },
    {
      id: "devices.read:sensor",
      reason: inEachLanguage((words) => words.reasons.lightLevel),
      asked: inEachLanguage((words) => words.reasons.lightLevelAsked),
    },
    {
      id: "workflows.manage",
      reason: inEachLanguage((words) => words.reasons.workflows),
      startsOn: true,
      asked: inEachLanguage((words) => words.reasons.workflowsAsked),
    },
  ],
  migrations: "migrations",
  actions: [
    ...moodActions,
    ...smartMoodActions,
    ...pressActions,
    ...scheduleActions,
    ...motionActions,
    slotMotion,
  ],
  events: [],
  provides: {
    entities: [moodType, turnOnType],
    roomSections: [
      defineRoomSection({
        id: "moods.room",
        title: inEachLanguage((words) => words.name),
        entityType: moodType.id,
        kind: "tiles",
        // The room's moods, named, in its row after its buttons; Moods'
        // place among the sections Sanctum keeps for its own.
        order: 200,
        press: runMood,
        preview: [
          {
            icon: "sparkles",
            name: inEachLanguage((words) => words.samples.aurora),
            active: true,
          },
          {
            icon: "book-open",
            name: inEachLanguage((words) => words.samples.reading),
            active: false,
          },
          {
            icon: "moon",
            name: inEachLanguage((words) => words.samples.night),
            active: false,
          },
        ],
      }),
    ],
    steps: [runMood, slotMotion],
    // What each press of a remote does (presses/).
    devicePages: [
      defineDevicePage({
        id: "moods.presses",
        title: inEachLanguage((words) => words.presses),
        kinds: ["button"],
      }),
    ],
  },
  // Following first, so no room's deletion or light's change falls
  // between following and catching up. Then it says again all it owns in
  // the core, from its own database: each mood, each room's turning on,
  // every job of its schedules, and the workflows for presses and motion.
  // After an update, the core keeps only what the new version's start says.
  async start(ctx) {
    const snapshots = createSnapshots();
    const snapshotDevices = new Map<string, DeviceInfo>();
    const follower = createMoodFollower(ctx, () => [
      ...snapshotDevices.values(),
    ]);
    running = { snapshots, snapshotDevices, follower };
    follower.start();
    await ctx.events.on("place.removed", async ({ place }) => {
      if (place.kind === "room") {
        await removeRoomMoods(ctx.storage.db, place.id);
        await removeRoomSchedules(ctx.storage.db, place.id);
        await removeRoomMotion(ctx.storage.db, place.id);
        snapshots.forget(place.id);
        await publishMoods(ctx, [place.id]);
        await syncJobs(ctx);
        await publishTurnOn(ctx, [place.id]);
        forgetMotion(place.id);
        await syncMotion(ctx, place.id);
      }
      await syncPresses(ctx);
    });
    // The home's day may now run in another time zone, its language names
    // smart moods and the workflows Moods keeps, and a room renamed names
    // the workflows motion runs in it.
    await ctx.events.on("place.changed", async ({ place, before }) => {
      if (
        place.kind === "home" &&
        before.kind === "home" &&
        place.timeZone !== before.timeZone
      ) {
        await syncJobs(ctx, { fresh: true });
        await publishTurnOn(ctx);
      }
      if (
        place.kind === "home" &&
        before.kind === "home" &&
        place.language !== before.language
      ) {
        await publishMoods(ctx);
        // The automations Moods keeps are named in the home's language.
        try {
          await syncPresses(ctx);
        } finally {
          await syncMotion(ctx);
        }
      }
      if (place.kind === "room" && place.name !== before.name) {
        forgetMotion(place.id);
        await syncMotion(ctx, place.id);
      }
    });
    for (const name of [
      "device.added",
      "device.changed",
      "device.removed",
    ] as const) {
      await ctx.events.on(name, async (event) => {
        const rooms = roomsOf(event);
        if (event.name === "device.removed") {
          snapshotDevices.delete(event.device.id);
        } else {
          snapshotDevices.set(event.device.id, event.device);
        }
        // The devices as these events have left them, with none read from
        // the core: every light of a room reports as the room is switched,
        // and a list of every device for each report costs the core more
        // than the report. What has changed since comes with its own event.
        // The rooms' moods go out from the follower, which takes a burst of
        // reports in one pass rather than holding each event for its own.
        const devices = [...snapshotDevices.values()];
        followMotionLights(event);
        follower.heard(rooms);
        const dark = await followLights(ctx, snapshots, rooms, devices);
        await publishTurnOn(ctx, lightsMoved(event) ? rooms : dark, devices);
        if (pressesFollow(event)) await syncPresses(ctx);
        for (const room of lightLevelMoved(event)) await syncMotion(ctx, room);
      });
    }
    // A permission switched on or off pauses or resumes presses and
    // motion; what the household chose for them stays either way.
    await ctx.events.on("permissions.changed", async () => {
      try {
        // What it may read of each device changed with it, and no device's
        // event says so.
        await holdDevices(ctx, snapshotDevices);
      } finally {
        try {
          await syncPresses(ctx);
        } finally {
          // Neither a failed read of the devices nor a failed remote sync
          // must leave motion running without the permission it needs.
          await syncMotion(ctx);
        }
      }
    });
    await catchUp(ctx, running);
  },
  // After the core restarted, what may have changed while it was away, as its
  // start catches up; what it follows stays.
  async resume(ctx) {
    forgetMotion();
    if (running) await catchUp(ctx, running);
  },
  async stop() {
    forgetMotion();
    running?.follower.stop();
    running = undefined;
  },
});

// Everything it owns in the core, said again from its own database and the
// home as it is now.
async function catchUp(
  ctx: AppContext,
  {
    snapshots,
    snapshotDevices,
  }: { snapshots: Snapshots; snapshotDevices: Map<string, DeviceInfo> },
) {
  const { rooms } = await ctx.places.list();
  const roomIds = rooms.map((room) => room.id);
  await keepRoomMoods(ctx.storage.db, roomIds);
  await keepRoomSchedules(ctx.storage.db, roomIds);
  await keepRoomMotion(ctx.storage.db, roomIds);
  await publishMoods(ctx);
  await holdDevices(ctx, snapshotDevices);
  await followLights(ctx, snapshots, roomIds, [...snapshotDevices.values()]);
  await syncJobs(ctx, { all: true });
  await publishTurnOn(ctx);
  await syncPresses(ctx);
  await syncMotion(ctx);
}

// Takes the home's devices as the core shows them now; their events keep
// them from then on.
async function holdDevices(ctx: AppContext, held: Map<string, DeviceInfo>) {
  const devices = await ctx.devices.list();
  held.clear();
  for (const device of devices) held.set(device.id, device);
}

// Follows the lights of these rooms, and keeps the snapshot of each that
// has just gone dark; the rooms that did.
async function followLights(
  ctx: AppContext,
  snapshots: Snapshots,
  rooms: readonly string[],
  devices: readonly DeviceInfo[],
) {
  if (rooms.length === 0) return [];
  const now = new Date();
  const dark: string[] = [];
  for (const roomId of new Set(rooms)) {
    const lights = snapshots.follow(
      roomId,
      lightsInRoom(devices, roomId),
      now.getTime(),
    );
    if (!lights) continue;
    await replaceSnapshot(
      ctx.storage.db,
      { kind: "room", id: roomId },
      { takenAt: now.toISOString(), lights },
    );
    dark.push(roomId);
  }
  return dark;
}

// Whether a light came, went or moved, which what turning its rooms on
// names follows. A report changes none of that.
function lightsMoved(event: DeviceEvent) {
  if (event.name !== "device.changed") return true;
  const { device, before } = event;
  return (
    device.roomId !== before.roomId ||
    !isDeepStrictEqual(lightFeatures(device), lightFeatures(before))
  );
}

function lightFeatures(device: DeviceInfo) {
  return device.capabilities
    .filter((capability) => capability.kind === "light")
    .map(({ id, features }) => ({ id, features }));
}

// Whether a remote came, went, moved, was renamed or changed its presses,
// or a light that presses may have chosen went, which the workflows Moods
// keeps for remotes follow. A press only marks a remote seen, which they
// do not.
function pressesFollow(event: DeviceEvent) {
  const button = buttonOf(event.device);
  if (event.name !== "device.changed") {
    return (
      button !== undefined ||
      (event.name === "device.removed" &&
        lightFeatures(event.device).length > 0)
    );
  }
  const before = event.before;
  const lights = new Set(lightFeatures(event.device).map((each) => each.id));
  if (lightFeatures(before).some((each) => !lights.has(each.id))) return true;
  return (
    (button !== undefined || buttonOf(before) !== undefined) &&
    (before.roomId !== event.device.roomId ||
      before.name !== event.device.name ||
      JSON.stringify(buttonOf(before)?.features) !==
        JSON.stringify(button?.features))
  );
}

// The rooms that gained or lost a sensor reading the light level, which
// the workflow motion turns their lights on with compares. A reading
// changes neither.
function lightLevelMoved(event: DeviceEvent): string[] {
  const reads = (device: DeviceInfo) =>
    device.roomId !== null && device.capabilities.some(readsLightLevel);
  if (event.name !== "device.changed") {
    return reads(event.device) ? [event.device.roomId!] : [];
  }
  const { device, before } = event;
  if (device.roomId === before.roomId && reads(device) === reads(before)) {
    return [];
  }
  return [
    ...new Set(
      [before, device].flatMap((each) => (reads(each) ? [each.roomId!] : [])),
    ),
  ];
}
