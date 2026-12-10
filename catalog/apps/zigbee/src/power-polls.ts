import type { ZigbeeDeviceEntry } from "./devices.js";

// Asking a plug what it draws while it is on and quiet. Many plugs report
// their power on a change of a few watts, some only when asked, and what a
// plug draws must be known soon after it changes, to tell a cycle running
// from one that ended. Zigbee2MQTT repeats the power it last heard with
// every message, of the link's quality as much as of the switch, so only a
// reading that differs from the last is fresh. A plug with any switch on
// that has said no fresh reading for 30 seconds is asked, and while its
// answers repeat it is asked half as often each time, to every 4 minutes:
// a router or a lamp draws the same for days, while a machine that runs
// draws a little more or less at each reading, and the core keeps time for
// a cycle from the last reading it heard (devices/cycles.ts). A fresh
// reading, or a switch turned on, has it asked each 30 seconds again. One
// that reports its changes is never asked, and one that is off, offline or
// forgotten is left alone.

export const powerPollMs = 30_000;

/** The properties a plug can be asked for what it draws, none where it can't. */
export const powerReadable = (device: ZigbeeDeviceEntry) =>
  device.battery
    ? []
    : device.capabilities.flatMap((each) =>
        each.kind === "power" ? each.readable : [],
      );

export function createPowerPolls({
  device,
  get,
  log,
  everyMs = powerPollMs,
  mostMs = everyMs * 8,
}: {
  /** The device Zigbee2MQTT lists now with this key. */
  device: (key: string) => ZigbeeDeviceEntry | undefined;
  /** Publishes on the device's <device>/get. */
  get: (
    device: ZigbeeDeviceEntry,
    payload: Record<string, string>,
  ) => Promise<void>;
  log: (message: string) => void;
  everyMs?: number;
  /** The longest wait between questions while the answers repeat. */
  mostMs?: number;
}) {
  const timers = new Map<string, NodeJS.Timeout>();
  const switches = new Map<string, Record<string, boolean>>();
  const readings = new Map<string, number>();
  let closed = false;

  function stop(key: string) {
    clearTimeout(timers.get(key));
    timers.delete(key);
  }

  function ask(key: string) {
    const found = device(key);
    const properties = found ? powerReadable(found) : [];
    if (!found || properties.length === 0) {
      stop(key);
      return;
    }
    get(
      found,
      Object.fromEntries(properties.map((property) => [property, ""])),
    ).catch((error: unknown) => {
      log(
        `could not read ${found.friendlyName} (${error instanceof Error ? error.message : String(error)})`,
      );
    });
  }

  function wait(key: string, ms = everyMs) {
    stop(key);
    if (closed) return;
    const timer = setTimeout(() => {
      // Asked again a while later should it not answer, or answer the
      // same, and later still each time.
      wait(key, Math.min(ms * 2, mostMs));
      ask(key);
    }, ms);
    // A plug's poll never keeps the app's process alive.
    timer.unref?.();
    timers.set(key, timer);
  }

  return {
    /**
     * A plug's message: the switches it says are on or off, by id, each
     * kept until it says otherwise, and the watts it says it draws. Only a
     * reading that differs from the last, or a switch turned on, puts the
     * question off to 30 seconds from now.
     */
    heard(key: string, on: Record<string, boolean>, watts?: number) {
      if (closed) return;
      const before = switches.get(key);
      const combined = { ...before, ...on };
      switches.set(key, combined);
      const fresh = watts !== undefined && watts !== readings.get(key);
      if (watts !== undefined) readings.set(key, watts);
      const turnedOn = Object.entries(on).some(
        ([id, isOn]) => isOn && before?.[id] !== true,
      );
      if (!Object.values(combined).includes(true)) {
        stop(key);
      } else if (fresh || turnedOn || !timers.has(key)) {
        wait(key);
      }
    },

    /** Not asked again until it says it is on: it went offline or away. */
    forget(key: string) {
      stop(key);
      switches.delete(key);
      readings.delete(key);
    },

    close() {
      closed = true;
      for (const key of [...timers.keys()]) stop(key);
      switches.clear();
      readings.clear();
    },
  };
}
