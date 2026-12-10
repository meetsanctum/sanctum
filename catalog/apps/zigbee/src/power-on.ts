import type { AppContext, DriverStaysOn } from "@meetsanctum/app-sdk";
import { and, eq } from "drizzle-orm";

import type { ZigbeeDeviceEntry } from "./devices.js";
import { capabilityId, type CapabilityMapping } from "./exposes.js";
import { powerOnBefore } from "./schema.js";
import { access, type ZigbeeExpose } from "./types.js";
import { stringValue } from "./values.js";

// How a device that stays on starts after a power cut. A fridge's plug
// should start on, whatever the household chose for it before: while the
// core lists a device among those that stay on (driver.staysOn), its
// power_on_behavior is "on", and what it was before is kept in the app's
// database; once the device is no longer listed, it is put back. A device
// whose setting can't be read is left as it is, since what it was could not
// be put back, and what was kept for one that left the network is dropped.

const setting = "power_on_behavior";

// What can be set, and read back as it was.
function isPowerOn(expose: ZigbeeExpose) {
  const bits = expose.access ?? access.state | access.set;
  return (
    expose.type === "enum" &&
    typeof expose.property === "string" &&
    (expose.name === setting || expose.property.startsWith(setting)) &&
    (bits & access.set) !== 0 &&
    (bits & (access.state | access.get)) !== 0 &&
    (expose.values ?? []).includes("on")
  );
}

/**
 * The property each switch or light of a device starts by after a power
 * cut, by its capability's id: its endpoint's own, else the device's.
 */
export function powerOnOf(
  exposes: readonly ZigbeeExpose[],
  capabilities: readonly CapabilityMapping[],
): Record<string, string> {
  const settings = exposes.filter(isPowerOn);
  const shared = settings.find((each) => !each.endpoint);
  const properties: Record<string, string> = {};
  for (const capability of capabilities) {
    if (capability.kind !== "switch" && capability.kind !== "light") continue;
    const own = settings.find(
      (each) =>
        each.endpoint && capabilityId(each, capability.kind) === capability.id,
    );
    const property = (own ?? shared)?.property;
    if (property) properties[capability.id] = property;
  }
  return properties;
}

export function createPowerOn({
  ctx,
  device,
  isOnNetwork = () => true,
  get,
  set,
  answerMs = 10_000,
}: {
  ctx: Pick<AppContext, "storage">;
  /** The device Zigbee2MQTT lists now with this key. */
  device: (key: string) => ZigbeeDeviceEntry | undefined;
  /** Whether Zigbee2MQTT's latest list has it at all, taken or not. */
  isOnNetwork?: (key: string) => boolean;
  /** Publishes on the device's <device>/get. */
  get: (
    device: ZigbeeDeviceEntry,
    payload: Record<string, string>,
  ) => Promise<void>;
  /** Publishes on the device's <device>/set. */
  set: (
    device: ZigbeeDeviceEntry,
    payload: Record<string, string>,
  ) => Promise<void>;
  /** How long a device is waited for to say how it starts. */
  answerMs?: number;
}) {
  // What each device last said of how it starts, by key and property.
  const heard = new Map<string, Map<string, string>>();
  const waiting = new Set<() => void>();
  let latest = 0;
  let pending = Promise.resolve();

  const said = (key: string, property: string) => heard.get(key)?.get(property);

  function note(key: string, property: string, value: string) {
    let values = heard.get(key);
    if (!values) {
      values = new Map();
      heard.set(key, values);
    }
    values.set(property, value);
  }

  // A published command is only accepted once the device says it took it.
  async function setTo(
    found: ZigbeeDeviceEntry,
    property: string,
    value: string,
  ) {
    let done!: (confirmed: boolean) => void;
    const answer = new Promise<boolean>((resolve) => {
      done = resolve;
    });
    const timer = setTimeout(() => done(false), answerMs);
    const check = () => {
      if (said(found.key, property) === value) done(true);
    };
    waiting.add(check);
    try {
      await set(found, { [property]: value });
      if (!(await answer)) {
        throw new Error(`${found.friendlyName} did not confirm ${property}`);
      }
    } finally {
      clearTimeout(timer);
      waiting.delete(check);
    }
  }

  // How it starts now: as it last said, or as it answers when asked. A
  // device that sleeps, or doesn't answer, can't say.
  async function startsNow(found: ZigbeeDeviceEntry, property: string) {
    const known = said(found.key, property);
    if (known !== undefined || found.battery) return known;
    let done!: (value: string | undefined) => void;
    const answer = new Promise<string | undefined>((resolve) => {
      done = resolve;
    });
    const timer = setTimeout(() => done(undefined), answerMs);
    const check = () => {
      const value = said(found.key, property);
      if (value !== undefined) done(value);
    };
    waiting.add(check);
    try {
      await get(found, { [property]: "" });
      return await answer;
    } finally {
      clearTimeout(timer);
      waiting.delete(check);
    }
  }

  const where = (key: string, property: string) =>
    and(eq(powerOnBefore.key, key), eq(powerOnBefore.property, property));

  return {
    /** Notes how a device says it starts, from what it publishes. */
    heard(found: ZigbeeDeviceEntry, state: Record<string, unknown>) {
      let isNew = false;
      for (const property of new Set(Object.values(found.powerOn))) {
        const value = stringValue(state[property]);
        if (value === null) continue;
        note(found.key, property, value);
        isNew = true;
      }
      if (isNew) waiting.forEach((check) => check());
    },

    forget(key: string) {
      heard.delete(key);
    },

    /**
     * Has every listed device start on after a power cut, keeping how it
     * started before, and puts every other one it set back. Each device is
     * tried, whatever another's outcome; one that could not be set is named
     * in the error, and the core hands the list again later, when only what
     * isn't set yet is asked or set again. One that can't say how it starts
     * fails rather than being skipped: it is most often unplugged, and is
     * set to start on once it answers.
     */
    staysOn({ devices: listed }: DriverStaysOn) {
      const call = ++latest;
      const checkCurrent = () => {
        if (call !== latest) throw new Error("staysOn call superseded");
      };
      // An older call finishes its current request before the latest list
      // takes over, so its writes cannot undo the newer list's settings.
      const run = pending.then(async () => {
        checkCurrent();
        const { db } = ctx.storage;
        const kept = await db.select().from(powerOnBefore).all();
        const keptValue = (key: string, property: string) =>
          kept.find((each) => each.key === key && each.property === property)
            ?.value;
        const stays = new Set<string>();
        const failed: string[] = [];

        for (const { key, capabilities } of listed) {
          checkCurrent();
          const found = device(key);
          if (!found) {
            if (isOnNetwork(key)) failed.push(key);
            continue;
          }
          const properties = new Set(
            capabilities.flatMap((id) => found.powerOn[id] ?? []),
          );
          for (const property of properties) {
            checkCurrent();
            stays.add(`${key}\n${property}`);
            try {
              if (keptValue(key, property) === undefined) {
                const before = await startsNow(found, property);
                checkCurrent();
                if (before === undefined) {
                  failed.push(found.friendlyName);
                  continue;
                }
                await db
                  .insert(powerOnBefore)
                  .values({ key, property, value: before })
                  .onConflictDoNothing();
              }
              checkCurrent();
              if (said(key, property) !== "on") {
                await setTo(found, property, "on");
              }
            } catch {
              checkCurrent();
              failed.push(found.friendlyName);
            }
          }
        }

        for (const { key, property, value } of kept) {
          checkCurrent();
          if (stays.has(`${key}\n${property}`)) continue;
          const found = device(key);
          if (!found) {
            // One that left the network, or was removed, has nothing to put
            // back; one still on it is tried again once it is taken.
            if (isOnNetwork(key)) {
              failed.push(key);
            } else {
              await db.delete(powerOnBefore).where(where(key, property));
            }
            continue;
          }
          try {
            if (
              Object.values(found.powerOn).includes(property) &&
              said(key, property) !== value
            ) {
              await setTo(found, property, value);
            }
            checkCurrent();
            await db.delete(powerOnBefore).where(where(key, property));
          } catch {
            checkCurrent();
            failed.push(found.friendlyName);
          }
        }

        checkCurrent();
        if (failed.length > 0) {
          throw new Error(
            `could not set how ${[...new Set(failed)].join(", ")} start after a power cut`,
          );
        }
      });
      pending = run.catch(() => {});
      return run;
    },
  };
}
