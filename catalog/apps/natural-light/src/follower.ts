import {
  isActionError,
  type AppContext,
  type DeviceInfo,
} from "@meetsanctum/app-sdk";
import { isDeepStrictEqual } from "node:util";

import { takeInLights } from "./choices.js";
import {
  followAgainFrom,
  followAll,
  followDevice,
  followOptionsFor,
  letGoAll,
  publishAll,
  rememberLightChanges,
  type LightChange,
  type RunForLight,
  type Timing,
} from "./lights.js";
import { publishButtons, publishRooms } from "./rooms.js";

// How many lights take their looks at once: enough for a room switched
// together, while a driver's calls under way leave room for the household's
// own commands.
const maxFollowing = 8;

// What one device's events left to follow: its lights' changes, the rooms
// it was and is in, and when it answered again after being offline.
type DeviceChange = {
  lights: Map<string, LightChange>;
  rooms: Set<string | null>;
  cameBackAt?: Date;
  backRooms: string[];
  // The rooms' buttons it waits for (buttonsShown).
  buttonsAt: number;
};

// What natural light does while it runs, beside its job and its actions. Its
// start takes in the lights that follow it by default and publishes where
// each stands and each room's button, from its own database, setting none,
// since that's how a failed update of it is undone; the job then sets them.
// Changes reach the lights and the buttons at once rather than at the next
// check, through a loop the start began, since work launched by a handler
// loses its access to the core as soon as that handler returns:
//
// - New settings (settings.changed): a new curve reaches every light.
//   Switched off, natural light lets go of every light, which keeps the
//   look it has, and its room buttons go; switched on again, every light
//   that follows takes the curve at once, whatever was set while it was off.
// - Where the home is (location.changed): the curve there reaches every
//   light, and the rooms' buttons show once the home has a location.
// - A light added to the home (device.added): it follows at once, unless
//   the household left it out.
// - A light that changed or went (device.changed, device.removed): its
//   room's button says so first, in a loop of its own, then where it stands,
//   as when a mood pauses it, and one someone let go of takes the curve.
//   Following it waits for that button: a pause is written to the database,
//   and on a slow disk a write ahead of the button held it for seconds. One
//   that answers again after being offline, as a bulb behind a wall switch
//   does, counts as switched off and on: any pause or dim ends and it takes
//   the curve at once.

export function createFollower(
  ctx: AppContext,
  timing: Timing,
  runForLight: RunForLight,
) {
  let isStopped = false;
  let isSettingsChanged = false;
  let isDeviceAdded = false;
  let isLocationChanged = false;
  // The devices that changed meanwhile, and the rooms they were and are in.
  const changed = new Map<string, DeviceChange>();
  let following = 0;
  const waitingLights: (() => void)[] = [];
  const runChangedLight: RunForLight = (device, capability, work) =>
    runForLight(device, capability, async () => {
      if (following < maxFollowing) following++;
      else await new Promise<void>((resolve) => waitingLights.push(resolve));
      try {
        return await work();
      } finally {
        const next = waitingLights.shift();
        if (next) next();
        else following--;
      }
    });
  // A rejected command restores its preceding state and emits a change.
  // Do not turn that same state into another immediate attempt; the job
  // retries it, or a different device state starts a new attempt.
  const seen = new Map<string, DeviceInfo>();
  let wasOn: boolean | undefined;
  let wake: (() => void) | undefined;
  // The rooms whose lights changed, for their buttons (showButtons).
  const buttonRooms = new Set<string>();
  // Those where a light that is back from offline has yet to be followed,
  // by how many: following ends its pause, so the button waits for that.
  const backRooms = new Map<string, number>();
  let wakeButtons: (() => void) | undefined;
  // How many times rooms were marked for their buttons, and up to which of
  // those the buttons have gone out, with who waits for that.
  let buttonsAsked = 0;
  let buttonsDone = 0;
  let buttonWaits: { at: number; done: () => void }[] = [];

  // Resolves once the buttons marked up to `at` have gone out, or failed to.
  function buttonsShown(at: number) {
    if (isStopped || buttonsDone >= at) return Promise.resolve();
    return new Promise<void>((done) => buttonWaits.push({ at, done }));
  }

  function buttonsShownUpTo(at: number) {
    buttonsDone = Math.max(buttonsDone, at);
    const waits = buttonWaits;
    buttonWaits = [];
    for (const wait of waits) {
      if (isStopped || wait.at <= buttonsDone) wait.done();
      else buttonWaits.push(wait);
    }
  }
  // The home's devices as their events have left them, read from the core
  // as the app starts and resumes, and whether that read succeeded. A room's
  // button asks the core for its lights only where these say it may have
  // changed (publishButtons); nothing is published from them.
  const held = new Map<string, DeviceInfo>();
  let isHeld = false;
  const heldDevices = () => (isHeld ? [...held.values()] : null);

  // The core hands an app no event until its start or resume has finished,
  // so none falls between this read and the events that keep it.
  async function holdDevices() {
    isHeld = false;
    try {
      const devices = await ctx.devices.list();
      held.clear();
      for (const device of devices) held.set(device.id, device);
      isHeld = true;
    } catch (error) {
      ctx.log(
        `could not read the devices to hold (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  }

  // Every light to the settings as they stand now, those it set a moment
  // ago too.
  async function takeNewSettings() {
    const options = await followOptionsFor(ctx, timing);
    const isTurnedOn = options.isOn && wasOn === false;
    if (!options.isOn && wasOn !== false) {
      await letGoAll(ctx, runForLight);
    }
    if (isTurnedOn) {
      await followAgainFrom(ctx, options.now());
    }
    wasOn = options.isOn;
    await followAll(ctx, { ...options, isDueNow: true }, runForLight);
    await publishRooms(ctx, options);
  }

  // The curve where the home is now, for every light and every room.
  async function takeNewLocation() {
    const options = await followOptionsFor(ctx, timing);
    await followAll(ctx, { ...options, isDueNow: true }, runForLight);
    await publishRooms(ctx, options);
  }

  // Lights added meanwhile, which follow unless left out.
  async function takeInNewLights() {
    const began = await takeInLights(ctx, runForLight);
    const options = await followOptionsFor(ctx, timing);
    if (began.length > 0) await followAll(ctx, options, runForLight);
    await publishRooms(ctx, options);
  }

  // The rooms of lights back from offline that have now been followed, once
  // for each such light.
  function followedBackIn(rooms: string[]) {
    for (const room of rooms.splice(0)) {
      const left = (backRooms.get(room) ?? 1) - 1;
      if (left > 0) backRooms.set(room, left);
      else backRooms.delete(room);
    }
  }

  // Whether a room's button waits for a light back from offline. Asked as a
  // button is about to go out, since a light may come back while its room's
  // publication waits its turn.
  const waitsForBack = (room: string) => backRooms.has(room);

  const hasPendingUpdates = () =>
    isSettingsChanged || isLocationChanged || isDeviceAdded;

  // Lights that changed meanwhile, and their rooms' buttons, side by side
  // as the core switches a room's lights. The core hands the app one event
  // at a time, so a room's lights can join the pass while the initial
  // devices are still being followed and no other update is waiting.
  // Each light's own calls still finish in order (runForLight).
  async function takeChanges() {
    const rooms = new Set<string | null>();
    const backRoomsFollowed: string[] = [];
    const started = new Set<string>();
    const failures: unknown[] = [];
    let active = 0;
    let initialActive = 0;
    // A second change for the same device waits for the next pass.
    function startChanges(isInitial = false) {
      for (const [id, change] of changed) {
        if (active >= maxFollowing || isStopped) break;
        if (started.has(id)) continue;
        started.add(id);
        changed.delete(id);
        for (const room of change.rooms) rooms.add(room);
        backRoomsFollowed.push(...change.backRooms);
        active++;
        if (isInitial) initialActive++;
        void takeChange(id, change)
          .catch((error) => failures.push(error))
          .finally(() => {
            active--;
            if (isInitial) initialActive--;
            wake?.();
          });
      }
    }

    async function takeChange(deviceId: string, change: DeviceChange) {
      let device: DeviceInfo | null;
      try {
        device = await ctx.devices.state(deviceId);
      } catch (error) {
        if (!isActionError(error) || error.code !== "not_found") throw error;
        device = null;
      }
      if (
        device &&
        !change.cameBackAt &&
        isDeepStrictEqual(seen.get(deviceId), device)
      ) {
        return;
      }
      const options = await followOptionsFor(ctx, timing);
      if (device) seen.set(deviceId, device);
      else seen.delete(deviceId);
      // Its room's button first, which a pause written now would hold.
      await buttonsShown(change.buttonsAt);
      // One light that can't be set leaves the others' changes, and their
      // rooms' buttons, to go on.
      try {
        await followDevice(
          ctx,
          deviceId,
          options,
          runChangedLight,
          change.cameBackAt,
          change.lights,
        );
      } catch (error) {
        ctx.log(
          `could not follow ${device?.name ?? deviceId} (${error instanceof Error ? error.message : String(error)})`,
        );
      }
    }
    startChanges(true);
    while (active > 0) {
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
      wake = undefined;
      if (initialActive > 0 && !hasPendingUpdates()) startChanges();
    }
    // Those back from offline are followed now. A room where another came
    // back since waits for that one, whose own turn publishes it.
    followedBackIn(backRoomsFollowed);
    if (failures.length > 0) throw failures[0];
    await publishRooms(ctx, timing, {
      rooms: [...rooms],
      waits: waitsForBack,
    });
  }

  const isAsked = () => hasPendingUpdates() || changed.size > 0;

  // The rooms' buttons as their lights stand now, in a loop of its own:
  // following takes a moment for each light, and a button that waited its
  // turn behind them would trail the room's button for all its lights.
  async function showButtons() {
    while (!isStopped) {
      if (buttonRooms.size === 0) {
        await new Promise<void>((resolve) => {
          wakeButtons = resolve;
        });
        wakeButtons = undefined;
      }
      if (isStopped) return;
      const upTo = buttonsAsked;
      const rooms = [...buttonRooms].filter((room) => !waitsForBack(room));
      buttonRooms.clear();
      if (rooms.length > 0) {
        try {
          await publishButtons(ctx, rooms, waitsForBack, heldDevices);
        } catch (error) {
          if (!isStopped) {
            ctx.log(
              `could not publish the room buttons (${error instanceof Error ? error.message : String(error)})`,
            );
          }
        }
      }
      buttonsShownUpTo(upTo);
    }
  }

  async function run() {
    while (!isStopped) {
      // One at a time: a change meanwhile runs right after.
      if (!isAsked()) {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = undefined;
      }
      if (isStopped) return;
      const settings = isSettingsChanged;
      const added = isDeviceAdded;
      const moved = isLocationChanged;
      isSettingsChanged = false;
      isDeviceAdded = false;
      isLocationChanged = false;
      try {
        if (added) await takeInNewLights();
        if (settings) await takeNewSettings();
        else if (moved) await takeNewLocation();
        if (changed.size > 0 && !isStopped && !hasPendingUpdates()) {
          await takeChanges();
        }
      } catch (error) {
        if (!isStopped) {
          ctx.log(
            `could not follow the change (${error instanceof Error ? error.message : String(error)})`,
          );
        }
      }
    }
  }

  // What start and resume publish: the lights that follow, those new
  // meanwhile included, and each room's button. Taking in may fail, as when
  // the core can't list the devices; the job tries again.
  async function publishStanding() {
    try {
      await takeInLights(ctx, runForLight);
    } catch (error) {
      ctx.log(
        `could not take in new lights (${error instanceof Error ? error.message : String(error)})`,
      );
    }
    await holdDevices();
    const options = await followOptionsFor(ctx, timing);
    wasOn = options.isOn;
    await publishAll(ctx, options, runForLight);
    await publishRooms(ctx, options, { always: true });
  }

  function heard(device: DeviceInfo, before?: DeviceInfo) {
    const change = changed.get(device.id) ?? {
      lights: new Map<string, LightChange>(),
      rooms: new Set<string | null>(),
      backRooms: [],
      buttonsAt: 0,
    };
    const now = timing.now();
    if (before) rememberLightChanges(change.lights, before, now);
    rememberLightChanges(change.lights, device, now);
    changed.set(device.id, change);
    change.rooms.add(device.roomId);
    if (before) change.rooms.add(before.roomId);
    const isBack =
      before?.availability === "offline" && device.availability !== "offline";
    if (isBack) {
      change.cameBackAt = now;
      if (device.roomId) {
        change.backRooms.push(device.roomId);
        backRooms.set(device.roomId, (backRooms.get(device.roomId) ?? 0) + 1);
      }
    }
    if (device.roomId || before?.roomId) buttonsAsked++;
    for (const room of [device.roomId, before?.roomId]) {
      if (room) buttonRooms.add(room);
    }
    change.buttonsAt = buttonsAsked;
    wake?.();
    wakeButtons?.();
  }

  return {
    async start() {
      await ctx.events.on("settings.changed", () => {
        isSettingsChanged = true;
        wake?.();
      });
      await ctx.events.on("location.changed", () => {
        isLocationChanged = true;
        wake?.();
      });
      // Each first keeps the device as the event leaves it, before anything
      // that could fail.
      await ctx.events.on("device.added", ({ device }) => {
        held.set(device.id, device);
        isDeviceAdded = true;
        wake?.();
      });
      await ctx.events.on("device.changed", ({ device, before }) => {
        held.set(device.id, device);
        heard(device, before);
      });
      await ctx.events.on("device.removed", ({ device }) => {
        held.delete(device.id);
        heard(device);
      });
      await publishStanding();
      void run();
      void showButtons();
    },
    /** Whether a room's button waits for a light back from offline. */
    waitsForBack,
    /** After the core restarted: all it owns, said again for the home now. */
    async resume() {
      await publishStanding();
    },
    stop() {
      isStopped = true;
      wake?.();
      wakeButtons?.();
      buttonsShownUpTo(buttonsAsked);
    },
  };
}
