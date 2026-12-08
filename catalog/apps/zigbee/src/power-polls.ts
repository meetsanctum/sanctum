import type { ZigbeeDeviceEntry } from "./devices.js";

// Asking a plug what it draws while it is on. Zigbee2MQTT can repeat cached
// power with unrelated reports, so messages cannot establish that a reading
// is fresh. Ask every 30 seconds while any switch is on; a plug that is off,
// offline or forgotten is left alone.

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
}) {
  const timers = new Map<string, NodeJS.Timeout>();
  const switches = new Map<string, Record<string, boolean>>();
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

  function wait(key: string) {
    stop(key);
    if (closed) return;
    const timer = setTimeout(() => {
      // Asked again a while later should it not answer.
      wait(key);
      ask(key);
    }, everyMs);
    // A plug's poll never keeps the app's process alive.
    timer.unref?.();
    timers.set(key, timer);
  }

  return {
    /**
     * The switches a plug's message says are on or off. Partial reports keep
     * the other switches' states and never postpone an active poll.
     */
    heard(key: string, on: Record<string, boolean>) {
      if (closed) return;
      const combined = { ...switches.get(key), ...on };
      switches.set(key, combined);
      if (!Object.values(combined).includes(true)) {
        stop(key);
      } else if (!timers.has(key)) {
        wait(key);
      }
    },

    /** Not asked again until it says it is on: it went offline or away. */
    forget(key: string) {
      stop(key);
      switches.delete(key);
    },

    close() {
      closed = true;
      for (const key of [...timers.keys()]) stop(key);
      switches.clear();
    },
  };
}
