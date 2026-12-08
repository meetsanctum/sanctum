import type { ZigbeeDeviceEntry } from "./devices.js";

// Asking a plug what it draws while it is on and quiet. Many plugs report
// their power on a change of a few watts, some only when asked, and what a
// plug draws must be known at least each minute while it powers something,
// to tell a cycle running from one that ended. So a plug that is on and has
// said nothing for 30 seconds is asked; one that reports more often is
// never asked, and one that is off, offline or forgotten is left alone.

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
     * A message from a plug that measures, which says whether it is on, or
     * null where it said nothing of that: asked again only after a quiet
     * spell, and only while on.
     */
    heard(key: string, on: boolean | null) {
      if (on === false) {
        stop(key);
      } else if (on === true || timers.has(key)) {
        wait(key);
      }
    },

    /** Not asked again until it says it is on: it went offline or away. */
    forget: stop,

    close() {
      closed = true;
      for (const key of [...timers.keys()]) stop(key);
    },
  };
}
