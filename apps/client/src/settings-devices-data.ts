import type { DeviceInfo, Places } from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { compare } from "@meetsanctum/app-sdk/words";
import { useCallback, useEffect, useRef, useState } from "react";

import { coreDevices } from "./core-devices";
import { coreJson } from "./core-fetch";
import { pressShownMs } from "./device-line";

// Settings → Devices' devices and rooms, read from the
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
  };
  const pending = useRef<Pending>(undefined);
  const update = useCallback((change: Update) => {
    pending.current?.updates.push(change);
    setDevices((current) => change(current ?? []));
  }, []);

  const refresh = useCallback(async () => {
    const request: Pending = { updates: [] };
    pending.current = request;
    const devicesRead = coreDevices();
    const placesRead = coreJson<Places>("/api/places");
    try {
      const [nextDevices, places] = await Promise.all([
        devicesRead,
        placesRead,
      ]);
      if (pending.current !== request) return;
      setDevices(
        request.updates.reduce(
          (current, change) => change(current),
          [...nextDevices],
        ),
      );
      setRooms(request.rooms ?? places.rooms);
    } finally {
      if (pending.current === request) pending.current = undefined;
    }
  }, []);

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
    update,
    changed,
    pressed,
    liveDevices,
    saveAttempts,
  };
}
