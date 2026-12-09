import type { AppContext } from "@meetsanctum/app-sdk";

import type { Broker } from "./broker.js";
import { messageOf } from "./broker.js";
import { deviceEntries, type ZigbeeDeviceEntry } from "./devices.js";
import type { createFirstList } from "./first-list.js";
import type { createJoining } from "./joining.js";
import type { ZigbeeDevice } from "./types.js";
import { isRecord, stringValue } from "./values.js";

// Zigbee2MQTT's device list as the core has it: each list registers the
// devices the core doesn't have as they are, says which are here, and
// follows the devices taken on their own topics, by name. A device that
// left the list is registered afresh if it comes back, and one the core
// would not take stays reachable as it was until the next list.

export function createDeviceList(options: {
  ctx: AppContext;
  broker: Broker;
  firstList: ReturnType<typeof createFirstList>;
  joining: ReturnType<typeof createJoining>;
  /** Each motion sensor's detection_interval, by key. */
  intervals: () => ReadonlyMap<string, number>;
  /** Drops what the driver learnt of a device since it was taken. */
  forgetState: (key: string) => void;
  /** Asks a device that is awake what it shows now. */
  read: (device: ZigbeeDeviceEntry) => void;
  isClosed: () => boolean;
}) {
  const { ctx, broker, firstList, joining, read, isClosed } = options;
  // The devices in Zigbee2MQTT's latest list that the core has taken, by
  // key and by name.
  const devices = new Map<string, ZigbeeDeviceEntry>();
  const byName = new Map<string, ZigbeeDeviceEntry>();
  // The registration the core last took for each key, so an unchanged
  // list registers nothing again.
  const registered = new Map<string, string>();
  // Every device in Zigbee2MQTT's latest list, by key, taken or not; none
  // until the first list arrives.
  let listed: Set<string> | undefined;
  // That list as it came, to register a device again from.
  let latestList: unknown = [];
  let needsStateRefresh = false;

  const deviceTopics = (name: string) => [
    broker.topic(name),
    broker.topic(name, "availability"),
  ];

  // Registers a device unless the core has it as it is; false when the
  // core would not take it.
  async function take(entry: ZigbeeDeviceEntry) {
    if (isClosed()) return false;
    const registration = JSON.stringify(entry.registration);
    if (registered.get(entry.key) === registration) {
      return true;
    }
    try {
      await ctx.devices.register(entry.registration);
    } catch (error) {
      ctx.log(`could not register ${entry.friendlyName} (${messageOf(error)})`);
      return false;
    }
    if (!registered.has(entry.key)) {
      ctx.log(`registered ${entry.friendlyName} (${entry.key})`);
    }
    registered.set(entry.key, registration);
    return true;
  }

  // What the driver keeps of a device until it is back in a list.
  function forgetState(key: string) {
    registered.delete(key);
    options.forgetState(key);
  }

  async function sync(payload: unknown) {
    if (!Array.isArray(payload)) return;
    latestList = payload;
    const list = payload.filter(isRecord) as ZigbeeDevice[];
    listed = new Set(
      list.flatMap((device) => stringValue(device.ieee_address) ?? []),
    );
    // A device that left the list is registered afresh if it comes back,
    // as when it is removed and joins again.
    for (const key of registered.keys()) {
      if (!listed.has(key)) {
        forgetState(key);
      }
    }
    const subscribed = new Set(byName.keys());
    const taken: ZigbeeDeviceEntry[] = [];
    const changedCapabilities = new Set<string>();
    for (const entry of deviceEntries(payload, options.intervals())) {
      const previous = devices.get(entry.key);
      if (await take(entry)) {
        taken.push(entry);
        if (
          JSON.stringify(previous?.capabilities) !==
          JSON.stringify(entry.capabilities)
        ) {
          changedCapabilities.add(entry.key);
        }
        continue;
      }
      // The core keeps what it took before, so a device it has stays
      // reachable as it was, under its current name, until the next list
      // tries again.
      if (previous) {
        taken.push({ ...previous, friendlyName: entry.friendlyName });
      }
    }
    if (isClosed()) {
      return;
    }
    devices.clear();
    byName.clear();
    for (const entry of taken) {
      devices.set(entry.key, entry);
      byName.set(entry.friendlyName, entry);
    }
    // The list is every device Zigbee2MQTT has, so the core marks the rest
    // offline: one that left by itself, as after a reset, even while the
    // driver was not running, stays in the core until someone removes it
    // or it joins again, as itself; until then nothing reaches it. One the
    // core is removing it forgets instead. A device the core would not take
    // this time is still on the network.
    let unsaid: string | undefined;
    await ctx.devices.present({ keys: [...listed] }).catch((error: unknown) => {
      unsaid = messageOf(error);
      ctx.log(`could not say which devices are here (${unsaid})`);
    });
    broker.unsubscribe(
      [...subscribed].filter((name) => !byName.has(name)).flatMap(deviceTopics),
    );
    const added = taken.filter((entry) => !subscribed.has(entry.friendlyName));
    broker.subscribe(
      added.flatMap((entry) => deviceTopics(entry.friendlyName)),
    );
    // What changed while the broker was away is lost with the session, so
    // after a reconnect it reads every device again, by its current name.
    // A changed definition can give a known device something new to read.
    const refresh = needsStateRefresh
      ? taken
      : taken.filter(
          (entry) =>
            !subscribed.has(entry.friendlyName) ||
            changedCapabilities.has(entry.key),
        );
    refresh.forEach(read);
    needsStateRefresh = false;
    await joining.listed(list, (key) => devices.has(key));
    // The start waits for the first list. A device the core wouldn't take
    // stays out, as on any list; a core that can't hear which are here fails it.
    firstList.taken(unsaid);
    return unsaid;
  }

  return {
    /** The devices the core has taken, by key. */
    devices: devices as ReadonlyMap<string, ZigbeeDeviceEntry>,
    get: (key: string) => devices.get(key),
    byName: (name: string) => byName.get(name),
    /** Every device topic followed, to subscribe to again on a connection. */
    topics: () => [...byName.keys()].flatMap(deviceTopics),
    /** Whether a list has arrived, and whether it holds the key. */
    hasList: () => listed !== undefined,
    isListed: (key: string) => listed?.has(key) ?? false,

    /** The next list reads every device again, as after a reconnect. */
    refreshAll() {
      needsStateRefresh = true;
    },

    /** Takes a list Zigbee2MQTT published; what it couldn't say, if anything. */
    sync,

    /** Takes the latest list again, as after the core restarted. */
    resync: () => sync(latestList),

    /**
     * Forgets a device Zigbee2MQTT no longer has, so nothing it said late
     * reaches the core.
     */
    forget(key: string) {
      const device = devices.get(key);
      devices.delete(key);
      forgetState(key);
      listed?.delete(key);
      if (device) {
        byName.delete(device.friendlyName);
        broker.unsubscribe(deviceTopics(device.friendlyName));
      }
    },

    /**
     * Registers a device again from the latest list, with what the driver
     * has learned of it since.
     */
    async registerAgain(key: string) {
      const entry = deviceEntries(latestList, options.intervals()).find(
        (each) => each.key === key,
      );
      if (!entry || !(await take(entry)) || isClosed()) {
        return devices.get(key);
      }
      devices.set(entry.key, entry);
      byName.set(entry.friendlyName, entry);
      return entry;
    },
  };
}

export type DeviceList = ReturnType<typeof createDeviceList>;
