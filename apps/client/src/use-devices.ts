import {
  media as mediaCapability,
  onBattery,
  type AudioCommand,
  type CapabilityInfo,
  type DeviceInfo,
  type LightCommand,
  type MediaCommand,
  type LightsPlace,
  type LightsRequest,
  type LightsResult,
  type LightsSet,
  type LightsSwitch,
  type LiveMessage,
  type Places,
} from "@meetsanctum/app-sdk";
import { useLanguage, type LiveFeed, type Tile } from "@meetsanctum/ui-sdk";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { AppBrief } from "./app-status";
import { coreDevices } from "./core-devices";
import { coreJson } from "./core-fetch";
import { sameData } from "./same-data";
import { useMinuteClock } from "./device-firmware";
import {
  supportsBrightness,
  supportsColour,
  supportsWhite,
  tileKey,
  tilesOf,
  type DeviceTile,
} from "./device-tiles";
import { playPauseCommand } from "./media";

// The home's devices and places as the shell shows them, for the sidebar,
// the dashboard and room and category pages alike: read whenever the shell
// refreshes its live feed and kept current by it in between. A command from
// here, from a tile, a device's detail, a button for all the lights or a
// room section's tile, shows on its tile as pending at once; one that the
// core could not deliver or that the device did not confirm shows on its
// tile for a moment, without a message. A remote's press shows on its tile
// for a few seconds. While the home has a motion sensor, the tiles move on
// each minute, so "Quiet for 12 min" keeps counting.

// How long a command from here may take to show as pending, and how long
// after it went out a device that never confirms it still fails its tile,
// in ms: the core waits 6 s for the device once it has delivered it, and
// as long again once it has sent it again.
const pendingWithin = 10_000;
const confirmWithin = 90_000;
// How long a remote's tile shows a press, in ms.
export const pressShownMs = 5_000;

// A command from here, followed until its device confirms it or it fails.
type Sent = {
  at: number;
  pending: boolean;
  failed: boolean;
  onFailure?: (key: string) => void;
};

type CommandTarget = Pick<Tile, "key" | "deviceId" | "capabilityId"> & {
  kind: Tile["kind"] | "audio";
};

// The on or off and level a command from here asks of a tile, which the tile
// shows as pending from the moment it goes out, rather than once the core
// has taken it. Only what the core is sure to ask of the device shows: a
// colour, or a level held for a light that is off, waits for its answer.
type Asked = { on: boolean; brightness?: number };

function askedOf(command: LightCommand): Asked | undefined {
  if (command.on === false || command.brightness === 0) return { on: false };
  if (command.brightness !== undefined) {
    return { on: true, brightness: command.brightness };
  }
  return command.on === undefined ? undefined : { on: true };
}

function isAskedShown(capability: CapabilityInfo, asked: Asked) {
  return Object.entries(asked).every(
    ([field, value]) =>
      (capability.state as Record<string, unknown> | null)?.[field] === value,
  );
}

// The capability as the core will show it once it has taken the command.
function pendingAs(capability: CapabilityInfo, asked: Asked): CapabilityInfo {
  if (
    (capability.kind !== "light" && capability.kind !== "switch") ||
    isAskedShown(capability, asked)
  ) {
    return capability;
  }
  return {
    ...capability,
    state: { ...capability.state, ...asked },
    desired: { ...capability.desired, ...asked },
    sync: "pending",
  } as CapabilityInfo;
}

const lightQueueKey = (place: LightsPlace) =>
  place.kind === "room" || place.kind === "floor"
    ? `${place.kind}:${place.id}`
    : undefined;

/** The devices and places this client may see, with what changes them. */
export function useDevices(live: LiveFeed) {
  // The language the tiles' words are in.
  const language = useLanguage();
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [places, setPlaces] = useState<Places>();
  // Whether the core has answered with the home's devices yet.
  const [loaded, setLoaded] = useState(false);

  type DeviceUpdate = (current: DeviceInfo[]) => DeviceInfo[];
  const pendingLoad = useRef<{
    updates: DeviceUpdate[];
    places?: Places;
  } | null>(null);
  const [failures, setFailures] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
  // Each button's press of the last few seconds, by its tile's key.
  const [pressed, setPressed] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const pressTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const showPress = useCallback((key: string, action: string) => {
    setPressed((current) => new Map(current).set(key, action));
    clearTimeout(pressTimers.current.get(key));
    pressTimers.current.set(
      key,
      setTimeout(() => {
        pressTimers.current.delete(key);
        setPressed((current) => {
          const next = new Map(current);
          next.delete(key);
          return next;
        });
      }, pressShownMs),
    );
  }, []);
  useEffect(() => {
    const timers = pressTimers.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);
  // What the latest command from here asks of each tile, by its key, until
  // the core has answered it; null forgets what an earlier one asked.
  const [asks, setAsks] = useState<
    ReadonlyMap<string, { asked: Asked; by: object }>
  >(() => new Map());
  const ask = useCallback((keys: string[], asked: Asked | null) => {
    const by = {};
    // Forgetting what nothing asked leaves the tiles as they are, without
    // drawing them again.
    setAsks((current) => {
      if (!asked && !keys.some((key) => current.has(key))) return current;
      const next = new Map(current);
      for (const key of keys) {
        if (asked) next.set(key, { asked, by });
        else next.delete(key);
      }
      return next;
    });
    // Answered: the tile shows what the core says, unless a later command
    // from here asks something else meanwhile.
    return () =>
      setAsks((current) => {
        const next = new Map(current);
        for (const key of keys) {
          if (next.get(key)?.by === by) next.delete(key);
        }
        return next.size === current.size ? current : next;
      });
  }, []);
  const fail = useCallback((keys: string[]) => {
    if (keys.length === 0) return;
    setFailures((current) => {
      const next = new Map(current);
      for (const key of keys) next.set(key, (next.get(key) ?? 0) + 1);
      return next;
    });
  }, []);
  const pendingCommands = useRef(
    new Set<{
      deviceId: string;
      capabilityId: string;
    }>(),
  );
  // The latest command from here for each tile. One the core gives up on,
  // its state going from pending to conflict, fails like one it could not
  // deliver: tapping a light that has no power should not pass quietly.
  // Other clients' commands stay quiet, and each command fails at most once.
  const sent = useRef(new Map<string, Sent>());
  const failOnce = useCallback(
    (commands: [string, Sent][]) => {
      const keys: string[] = [];
      for (const [key, command] of commands) {
        if (command.failed) continue;
        command.failed = true;
        keys.push(key);
        command.onFailure?.(key);
      }
      fail(keys);
    },
    [fail],
  );
  // States are followed as they arrive, in the core's order, not as they
  // render, so updates batched into one render are not missed.
  const follow = useCallback(
    (deviceId: string, capabilities: CapabilityInfo[]) => {
      const now = Date.now();
      const failed: [string, Sent][] = [];
      for (const capability of capabilities) {
        const key = tileKey(deviceId, capability.id);
        const command = sent.current.get(key);
        if (!command) continue;
        const age = now - command.at;
        if (age > confirmWithin || (!command.pending && age > pendingWithin)) {
          sent.current.delete(key);
        } else if (capability.sync === "pending") {
          command.pending = true;
        } else if (command.pending) {
          // Confirmed, held until the light turns on, or given up on.
          sent.current.delete(key);
          if (capability.sync === "conflict") failed.push([key, command]);
        }
      }
      failOnce(failed);
    },
    [failOnce],
  );
  const send = useCallback(
    (
      keys: string[],
      onFailure?: Sent["onFailure"],
      followConfirmation = true,
    ) => {
      const at = Date.now();
      return keys.map((key): [string, Sent] => {
        const command = { at, pending: false, failed: false, onFailure };
        if (followConfirmation) sent.current.set(key, command);
        return [key, command];
      });
    },
    [],
  );
  // Delivery can finish before a light confirms, and a conflict can arrive
  // before the HTTP response. Use both to tell whether the whole group failed.
  const followLights = useCallback(
    (failureKey: string | undefined) => {
      if (!failureKey) return;
      const conflicts = new Set<string>();
      let switched: number | undefined;
      let finished = false;
      const report = () => {
        if (finished) return;
        finished = true;
        conflicts.clear();
        fail([failureKey]);
      };
      return {
        onFailure(key: string) {
          if (finished) return;
          conflicts.add(key);
          if (conflicts.size === switched) report();
        },
        delivered(count: number, missed: ReadonlySet<string>) {
          switched = count;
          // The group counts delivery failures separately from later conflicts.
          for (const key of missed) conflicts.delete(key);
          if (count === 0 ? missed.size > 0 : conflicts.size >= count) report();
          if (count === 0) {
            finished = true;
            conflicts.clear();
          }
        },
        report,
      };
    },
    [fail],
  );
  // Stops following commands that failed, unless a newer one replaced them.
  const forget = useCallback((commands: [string, Sent][]) => {
    for (const [key, command] of commands) {
      if (sent.current.get(key) === command) sent.current.delete(key);
    }
  }, []);

  // Replay changes received during a snapshot request over that snapshot.
  // Otherwise a slow HTTP response can undo a live update or a removal.
  const updateDevices = useCallback((update: DeviceUpdate) => {
    pendingLoad.current?.updates.push(update);
    setDevices(update);
  }, []);

  const load = useCallback(async () => {
    const request = {
      updates: [] as DeviceUpdate[],
      places: undefined as Places | undefined,
    };
    pendingLoad.current = request;
    try {
      const [nextDevices, nextPlaces] = await Promise.all([
        coreDevices(),
        coreJson<Places>("/api/places"),
      ]);
      if (pendingLoad.current !== request) return;
      const currentDevices = request.updates.reduce(
        (current, update) => update(current),
        nextDevices,
      );
      // Follow the replayed state too: an older snapshot must not confirm
      // or fail a command that a newer update still shows as pending.
      for (const device of currentDevices) {
        follow(device.id, device.capabilities);
      }
      setDevices(currentDevices);
      setPlaces(request.places ?? nextPlaces);
      setLoaded(true);
    } finally {
      if (pendingLoad.current === request) pendingLoad.current = null;
    }
  }, [follow]);

  const apply = useCallback(
    (message: LiveMessage) => {
      if (message.type === "places") {
        if (pendingLoad.current) pendingLoad.current.places = message.places;
        setPlaces(message.places);
        return;
      }
      if (message.type === "press") {
        showPress(tileKey(message.device, message.capability), message.action);
        return;
      }
      if (message.type !== "device") return;
      const { id, device } = message;
      for (const command of pendingCommands.current) {
        if (command.deviceId === id) pendingCommands.current.delete(command);
      }
      if (device) {
        // Once the core shows the requested state as pending, its updates
        // take over, even if the HTTP response is still on its way. A later
        // conflict or another client's command would revive the local guess.
        // Snapshots alone may still be from before the command.
        setAsks((current) => {
          if (current.size === 0) return current;
          const next = new Map(current);
          for (const capability of device.capabilities) {
            const key = tileKey(id, capability.id);
            const each = next.get(key);
            if (
              each &&
              capability.sync === "pending" &&
              isAskedShown(capability, each.asked)
            )
              next.delete(key);
          }
          return next.size === current.size ? current : next;
        });
        follow(id, device.capabilities);
      } else {
        for (const key of sent.current.keys()) {
          if (key.startsWith(`${id}/`)) sent.current.delete(key);
        }
      }
      updateDevices((current) => {
        if (!device) {
          return current.filter((each) => each.id !== id);
        }
        return current.some((each) => each.id === id)
          ? current.map((each) => (each.id === id ? device : each))
          : [...current, device];
      });
    },
    [updateDevices, follow, showPress],
  );

  // The core answers with the capability as it now stands, the asked-for
  // state pending until the device confirms it. When it cannot deliver the
  // command, it keeps the state from before and says so. A switch takes
  // only on or off: a brightness above 0 turns it on. Media and audio
  // commands go as they are, and show once the core has taken them.
  const command = useCallback(
    async (
      { key, deviceId, capabilityId, kind }: CommandTarget,
      asked: LightCommand | MediaCommand | AudioCommand,
      onFailure?: () => void,
    ) => {
      // A later command or a live device update takes precedence over this
      // response, which may arrive after the device has already answered.
      for (const pending of pendingCommands.current) {
        if (
          pending.deviceId === deviceId &&
          pending.capabilityId === capabilityId
        ) {
          pendingCommands.current.delete(pending);
        }
      }
      const pending = { deviceId, capabilityId };
      pendingCommands.current.add(pending);
      // A media command with no target is done on delivery. Its response
      // can still carry the pending state of an earlier press.
      const followConfirmation =
        kind !== "media" ||
        Object.keys(mediaCapability.desired(asked as MediaCommand)).length > 0;
      const commands = send([key], onFailure, followConfirmation);
      const light = asked as LightCommand;
      const isDirect = kind === "media" || kind === "audio";
      const sending =
        kind === "light" || isDirect
          ? asked
          : { on: light.on ?? (light.brightness ?? 0) > 0 };
      const shown = isDirect ? undefined : askedOf(sending as LightCommand);
      const answered = shown ? ask([key], shown) : undefined;
      try {
        const capability = await coreJson<CapabilityInfo>(
          "/api/devices/command",
          {
            method: "POST",
            json: {
              device: deviceId,
              capability: capabilityId,
              command: sending,
            },
          },
        );
        // For a command that asks for state, the answer tells whether the
        // command is still waiting for a report or has finished.
        const [, command] = commands[0]!;
        if (sent.current.get(key) === command) {
          if (capability.sync === "pending") command.pending = true;
          else sent.current.delete(key);
        }
        if (!pendingCommands.current.has(pending)) return;
        updateDevices((current) =>
          current.map((device) =>
            device.id === deviceId
              ? {
                  ...device,
                  capabilities: device.capabilities.map((each) =>
                    each.id === capability.id ? capability : each,
                  ),
                }
              : device,
          ),
        );
      } catch (error) {
        // The core may already have put back the state from before, a
        // conflict among them, which failed the tile once.
        forget(commands);
        failOnce(commands);
        throw error;
      } finally {
        pendingCommands.current.delete(pending);
        answered?.();
      }
    },
    [updateDevices, send, forget, failOnce, ask],
  );

  // A light or switch turns on or off; a media player plays or pauses.
  const toggle = useCallback(
    (tile: Tile) =>
      command(
        tile,
        tile.kind === "media" ? playPauseCommand(tile) : { on: !tile.on },
      ),
    [command],
  );

  // 0 turns a light off; anything more turns it on at that level.
  const dim = useCallback(
    (tile: Tile, brightness: number) => command(tile, { brightness }),
    [command],
  );

  // A room's or a floor's presses go to the core in turn: the core skips
  // lights already where a press asks, so each waits for the one before it
  // in the same place to be answered before it goes out.
  const switchingPlaces = useRef(new Map<string, Promise<LightsResult>>());
  const inTurn = useCallback(
    async (place: LightsPlace, request: () => Promise<LightsResult>) => {
      const key = lightQueueKey(place);
      if (key === undefined) return request();
      const previous = switchingPlaces.current.get(key);
      const result = previous ? previous.then(request, request) : request();
      switchingPlaces.current.set(key, result);
      try {
        return await result;
      } finally {
        if (switchingPlaces.current.get(key) === result) {
          switchingPlaces.current.delete(key);
        }
      }
    },
    [],
  );

  // A place's lights, on or off, through the core, as a workflow's lights
  // step does. The live connection brings each light's new state. The core names the lights it could not switch; when
  // the whole call fails, each of `lights` it would have switched failed.
  const switchLights = useCallback(
    async (
      place: LightsPlace,
      lights: Tile[],
      to: LightsSwitch = "toggle",
      failureKey?: string,
    ) => {
      const reachable = lights.filter((tile) => !tile.disabled);
      const keys = reachable.map((tile) => tile.key);
      const on =
        to === "toggle" ? !reachable.some((tile) => tile.on) : to === "on";
      const key = lightQueueKey(place);
      const isQueued = key !== undefined && switchingPlaces.current.has(key);
      // A room's turn-on rule can leave individual lights off. Only the
      // core knows which ones it will turn on, so they wait for its live
      // state, and what an earlier command from here asked of them goes.
      // A queued off press also covers lights an earlier press may turn on.
      const answered = on
        ? ask(keys, null)
        : ask(
            isQueued
              ? keys
              : reachable.filter((tile) => tile.on).map((tile) => tile.key),
            { on },
          );
      const request = async () => {
        // The core may know more than the tiles did at the press. Follow
        // every light it might switch from when the request goes out.
        const confirmation = followLights(failureKey);
        const commands = send(keys, confirmation?.onFailure);
        try {
          const result = await coreJson<LightsResult>("/api/devices/lights", {
            method: "POST",
            json: { place, to } satisfies LightsRequest,
          });
          const failed = new Set(
            result.failed.map((each) => tileKey(each.device, each.capability)),
          );
          const failedCommands = commands.filter(([key]) => failed.has(key));
          forget(failedCommands);
          failOnce(failedCommands);
          confirmation?.delivered(result.switched, failed);
          return result;
        } catch (error) {
          forget(commands);
          const switching = new Set(
            reachable.filter((tile) => tile.on !== on).map((tile) => tile.key),
          );
          failOnce(commands.filter(([key]) => switching.has(key)));
          confirmation?.report();
          throw error;
        } finally {
          answered();
        }
      };
      return inTurn(place, request);
    },
    [send, followLights, forget, failOnce, ask, inTurn],
  );

  // Every light in a room or another place set together, as a room's Lights
  // tile and its detail set them: a brightness, a white or a colour. A
  // brightness changes only the lights that are on while any is, so it
  // shows on them as pending at once, as a light's own drag does; while
  // none is on the place comes on by its rooms' rules, which only the core
  // knows. A colour or a white reaches lights that can show it, even those
  // that are off. A white also turns on fixed-white lights. Appearance
  // requests wait for the core's live state. A brightness of 0 switches
  // them off. A room's or a floor's requests go in turn. The core
  // names the lights it could not set. When the whole call fails, each
  // that it would have set failed.
  const setLights = useCallback(
    async (
      place: LightsPlace,
      lights: Tile[],
      set: LightsSet,
      failureKey?: string,
    ) => {
      if (set.brightness === 0) {
        return switchLights(place, lights, "off", failureKey);
      }
      const reachable = lights.filter((tile) => !tile.disabled);
      const lit = reachable.filter((tile) => tile.on);
      let setting = lit.length > 0 ? lit : reachable;
      if (set.hue !== undefined) {
        setting = reachable.filter(supportsColour);
      } else if (set.colorTemperature !== undefined) {
        setting = reachable.filter(
          (tile) => !tile.on || supportsWhite(tile) || supportsColour(tile),
        );
      }
      const keys = setting.map((tile) => tile.key);
      const answered =
        set.brightness !== undefined && lit.length > 0
          ? ask(
              lit.filter(supportsBrightness).map((tile) => tile.key),
              { on: true, brightness: set.brightness },
            )
          : ask(keys, null);
      const request = async () => {
        const confirmation = followLights(failureKey);
        const commands = send(keys, confirmation?.onFailure);
        try {
          const result = await coreJson<LightsResult>("/api/devices/lights", {
            method: "POST",
            json: { place, set } satisfies LightsRequest,
          });
          const failed = new Set(
            result.failed.map((each) => tileKey(each.device, each.capability)),
          );
          const untracked = new Set(failed);
          const failedCommands = commands.filter(([key]) =>
            untracked.delete(key),
          );
          forget(failedCommands);
          failOnce(failedCommands);
          fail([...untracked]);
          confirmation?.delivered(result.switched, failed);
          return result;
        } catch (error) {
          forget(commands);
          failOnce(commands);
          confirmation?.report();
          throw error;
        } finally {
          answered();
        }
      };
      return inTurn(place, request);
    },
    [send, followLights, forget, failOnce, fail, ask, switchLights, inTurn],
  );

  // Read whenever the shell refreshes its live feed, which it first does
  // once the host has answered as itself, and followed over it in between.
  useEffect(
    () =>
      live.subscribe({
        message: apply,
        refresh: () => void load().catch(() => undefined),
      }),
    [live, apply, load],
  );

  // Presence's "Quiet for 12 min" and a contact sensor's "Open for 12 min"
  // count on, and a device on a battery whose driver no longer knows
  // whether it answers turns quiet once a day has passed (maintenance.ts),
  // without a live message.
  const ticks = devices.some(
    (device) =>
      device.capabilities.some(
        (each) => each.kind === "motion" || each.kind === "contact",
      ) ||
      (onBattery(device) && device.availability === "unknown"),
  );
  // The clock only moves the tiles on; they read the time afresh each time.
  const minute = useMinuteClock(ticks);
  // What each app that isn't running is doing, for its devices' tiles. The
  // home's apps are read below this, which hands them up as they change.
  const [appWords, setAppWords] = useState<ReadonlyMap<string, AppBrief>>(
    () => new Map(),
  );
  const showAppWords = useCallback(
    (next: ReadonlyMap<string, AppBrief>) =>
      setAppWords((current) =>
        current.size === next.size &&
        [...next].every(([app, word]) => current.get(app) === word)
          ? current
          : next,
      ),
    [],
  );
  const kept = useRef(new Map<string, DeviceTile>());
  const tiles = useMemo(() => {
    const shown =
      asks.size === 0
        ? devices
        : devices.map((device) => ({
            ...device,
            capabilities: device.capabilities.map((capability) => {
              const each = asks.get(tileKey(device.id, capability.id));
              return each ? pendingAs(capability, each.asked) : capability;
            }),
          }));
    const next = tilesOf(
      language,
      shown,
      places,
      pressed,
      Date.now(),
      appWords,
    ).map((tile) => {
      const failed = failures.get(tile.key);
      return failed ? { ...tile, failures: failed } : tile;
    });
    return keepUnchanged(next, kept.current);
  }, [language, devices, places, failures, pressed, asks, minute, appWords]);
  useLayoutEffect(() => {
    kept.current = new Map(tiles.map((tile) => [tile.key, tile]));
  }, [tiles]);
  // The same object while nothing in it changed, so what reads it is not
  // drawn again for a render that changed nothing here.
  return useMemo(
    () => ({
      places,
      devices,
      loaded,
      tiles,
      failures,
      load,
      apply,
      command,
      toggle,
      dim,
      switchLights,
      setLights,
      fail,
      appWords,
      showAppWords,
    }),
    [
      appWords,
      showAppWords,
      places,
      devices,
      loaded,
      tiles,
      failures,
      load,
      apply,
      command,
      toggle,
      dim,
      switchLights,
      setLights,
      fail,
    ],
  );
}

export type Devices = ReturnType<typeof useDevices>;

/**
 * What a tile does when switched or dimmed, the same functions each time so
 * a tile that didn't change isn't drawn again (DeviceTile is memoised). A
 * refusal or a failure shows on the tile, so nothing is thrown.
 */
export function useTileHandlers(devices: Pick<Devices, "toggle" | "dim">) {
  const { toggle, dim } = devices;
  const onToggle = useCallback(
    (tile: Tile) => void toggle(tile).catch(() => undefined),
    [toggle],
  );
  const onDim = useCallback(
    (tile: Tile, brightness: number) =>
      void dim(tile, brightness).catch(() => undefined),
    [dim],
  );
  return { onToggle, onDim };
}

// A tile that says the same as before keeps its object, so a tile drawn from
// it draws again only when it changed: one sensor's change otherwise drew
// every tile in the home again.
function keepUnchanged(next: DeviceTile[], kept: Map<string, DeviceTile>) {
  return next.map((tile) => {
    const before = kept.get(tile.key);
    return before && sameData(before, tile) ? before : tile;
  });
}
