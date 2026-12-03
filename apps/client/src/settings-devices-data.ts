import {
  historyFields,
  type DeviceInfo,
  type HistoryKept,
  type Places,
} from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { compare } from "@meetsanctum/app-sdk/words";
import { useCallback, useEffect, useRef, useState } from "react";

import { coreDevices } from "./core-devices";
import { coreJson } from "./core-fetch";
import { pressShownMs } from "./device-line";

// Settings → Devices' devices, rooms and history choices, read from the
// core and kept live: what changes while a read is on its way applies on top
// of its answer, and a remote's press shows on its line for a few seconds.

const compareNames = compare("en");
export const byName = (a: DeviceInfo, b: DeviceInfo) =>
  compareNames(a.name, b.name);

export function useSettingsDevices(
  live: LiveFeed,
  known: readonly DeviceInfo[] | undefined,
  knownRooms: Places["rooms"] | undefined,
) {
  const [devices, setDevices] = useState<DeviceInfo[] | undefined>(() =>
    known?.length ? [...known].sort(byName) : undefined,
  );
  const [rooms, setRooms] = useState<Places["rooms"]>(() => knownRooms ?? []);
  // Whether each device with a history keeps it.
  const [kept, setKept] = useState<Record<string, boolean>>({});
  const [initialReadDone, setInitialReadDone] = useState(false);
  // Live device messages received during a request take precedence over its response.
  const liveDevices = useRef(new Map<string, DeviceInfo | null>());
  // Each device's latest settings save, until it answers or a live message
  // for the device arrives.
  const saveAttempts = useRef(new Map<string, symbol>());
  // Each remote's press of the last few seconds, by device.
  const [pressed, setPressed] = useState<Record<string, string>>({});
  const pressTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  // What changed while a refresh was on its way is newer than its answer,
  // so it is applied on top of it, as Settings → Rooms does.
  type Update = (current: DeviceInfo[]) => DeviceInfo[];
  type Pending = {
    updates: Update[];
    rooms?: Places["rooms"];
    kept: Record<string, boolean>;
  };
  const pending = useRef<Pending>(undefined);
  const update = useCallback((change: Update) => {
    pending.current?.updates.push(change);
    setDevices((current) => change(current ?? []));
  }, []);
  const keepChanged = useCallback((device: string, value: boolean) => {
    if (pending.current) pending.current.kept[device] = value;
    setKept((current) => ({ ...current, [device]: value }));
  }, []);

  const refresh = useCallback(async () => {
    const request: Pending = { updates: [], kept: {} };
    pending.current = request;
    const devicesRead = coreDevices();
    const placesRead = coreJson<Places>("/api/places");
    // Without them, the menus leave the choice out.
    const historiesRead = coreJson<HistoryKept[]>("/api/history/devices").catch(
      () => [],
    );
    try {
      const [nextDevices, places, histories] = await Promise.all([
        devicesRead,
        placesRead,
        historiesRead,
      ]);
      if (pending.current !== request) return;
      setKept({
        ...Object.fromEntries(
          histories.map((each) => [each.device, each.kept]),
        ),
        ...request.kept,
      });
      setDevices(
        request.updates.reduce(
          (current, change) => change(current),
          [...nextDevices],
        ),
      );
      setRooms(request.rooms ?? places.rooms);
    } finally {
      // If another read failed first, let this one finish before retrying it.
      await historiesRead;
      if (pending.current === request) {
        pending.current = undefined;
        setInitialReadDone(true);
      }
    }
  }, []);

  // A device can arrive over the live feed after the initial read. Fetch
  // its recording choice before offering it in the menu.
  useEffect(() => {
    if (
      !initialReadDone ||
      !devices?.some(
        (device) =>
          kept[device.id] === undefined &&
          device.capabilities.some(
            (capability) => historyFields[capability.kind].length > 0,
          ),
      )
    )
      return;
    let current = true;
    void coreJson<HistoryKept[]>("/api/history/devices")
      .then((histories) => {
        if (!current) return;
        // A choice already made here is newer than this read.
        setKept((known) => {
          const added = histories.filter(
            (each) => known[each.device] === undefined,
          );
          if (added.length === 0) return known;
          return {
            ...known,
            ...Object.fromEntries(
              added.map((each) => [each.device, each.kept]),
            ),
          };
        });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [devices, kept, initialReadDone]);

  const changed = useCallback(
    (device: DeviceInfo) =>
      update((current) =>
        [...current.filter((each) => each.id !== device.id), device].sort(
          byName,
        ),
      ),
    [update],
  );

  useEffect(() => {
    const timers = pressTimers.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  useEffect(() => {
    void refresh().catch(() => undefined);
    return live.subscribe({
      message(message) {
        if (message.type === "press") {
          const { device, action } = message;
          setPressed((current) => ({ ...current, [device]: action }));
          clearTimeout(pressTimers.current.get(device));
          pressTimers.current.set(
            device,
            setTimeout(() => {
              pressTimers.current.delete(device);
              setPressed(({ [device]: _, ...rest }) => rest);
            }, pressShownMs),
          );
        } else if (message.type === "places") {
          if (pending.current) pending.current.rooms = message.places.rooms;
          setRooms(message.places.rooms);
        } else if (message.type === "device") {
          saveAttempts.current.delete(message.id);
          liveDevices.current.set(message.id, message.device);
          update((current) => {
            const others = current.filter((each) => each.id !== message.id);
            return message.device
              ? [...others, message.device].sort(byName)
              : others;
          });
        }
      },
      refresh: () => void refresh().catch(() => undefined),
    });
  }, [refresh, update, live]);

  return {
    devices,
    rooms,
    kept,
    keepChanged,
    update,
    changed,
    pressed,
    liveDevices,
    saveAttempts,
  };
}
