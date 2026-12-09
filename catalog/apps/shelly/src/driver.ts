import {
  ActionError,
  type AppContext,
  type DeviceInfo,
  type DriverAdd,
  type DriverAddResult,
  type DriverCommand,
  type DriverDiscovery,
  type DriverRemoval,
  type DriverRepair,
  type DriverRepairResult,
  type FoundReport,
  maxFound,
} from "@meetsanctum/app-sdk";

import {
  connectOnce,
  createConnection,
  DeviceChanged,
  defaultTimings,
  type Address,
  type Connection,
  type Opened,
  type Snapshot,
  type Timings,
} from "./connection.js";
import { modelName, typeOf } from "./models.js";
import { callsOf, partsOf, registrationOf } from "./parts.js";
import { PasswordNeeded, ShellyError, WrongPassword } from "./rpc.js";
import { announcedOf, type Announced } from "./sightings.js";

// Shelly's side of the Drivers contract. It keeps no list of its devices:
// they are the core's record of what it added, read with the Shelly id
// each was added by, and the password of each that has one is a secret of
// its own. Where each one is comes from what the home's network announces,
// so a device keeps its place in the home when its address changes.

export type DriverOptions = { timings?: Partial<Timings> };

/** The secret that keeps a device's password. */
export const passwordOf = (key: string) => `password:${key}`;

const askPassword = { asks: ["password"] };
const wrongPassword = {
  asks: ["password"],
  refused: { question: "password", refusal: "wrongPassword" },
};

type Owned = {
  key: string;
  connection: Connection;
  /** What the core last took of it, and of each part's state. */
  registered: string | null;
  reported: Map<string, string>;
  /** Its writes to the core, one after the other. */
  writes: Promise<void>;
};

export function createDriver(ctx: AppContext, options: DriverOptions = {}) {
  const timings = { ...defaultTimings, ...options.timings };
  // What the network announces, by each sighting's name, and by key.
  const sightings = new Map<string, Announced>();
  const announced = new Map<string, Announced>();
  const owned = new Map<string, Owned>();
  let stopped = false;
  // Found devices go to the core one list at a time, in order.
  let listing = Promise.resolve();

  function addressOf(key: string): Address | null {
    const found = announced.get(key);
    const host = found?.addresses[0];
    return found && host ? { host, port: found.port } : null;
  }

  // Every device Add devices lists: those announced that the home hasn't added.
  function listFound() {
    listing = listing.then(async () => {
      if (stopped) return;
      const found: FoundReport[] = [];
      for (const [key, each] of announced) {
        if (owned.has(key)) continue;
        found.push({
          key,
          name: `Shelly ${modelName(each.app)}`,
          // Its address, as its own screen or web page shows it, tells two
          // of the same model apart.
          description: each.addresses[0] ?? null,
          type: typeOf(each.app),
        });
      }
      await ctx.devices
        .found(found.slice(0, maxFound))
        .catch((error: unknown) => {
          ctx.log(`could not list the devices found (${String(error)})`);
        });
    });
    return listing;
  }

  // Tells the core what a device is now: its record where that changed,
  // then the state of each part that changed.
  async function sync(device: Owned, snapshot: Snapshot) {
    const parts = partsOf(snapshot);
    const registration = registrationOf(device.key, snapshot, parts);
    const said = JSON.stringify(registration);
    if (device.registered !== said) {
      await ctx.devices.register(registration);
      device.registered = said;
      device.reported.clear();
    }
    const states: Record<string, unknown> = {};
    for (const part of parts) {
      if (!part.state) {
        // The core takes only complete states; send its next reading anew.
        device.reported.delete(part.capability.id);
        continue;
      }
      const state = JSON.stringify(part.state);
      if (device.reported.get(part.capability.id) === state) continue;
      states[part.capability.id] = part.state;
      device.reported.set(part.capability.id, state);
    }
    if (Object.keys(states).length > 0) {
      await ctx.devices.report({ key: device.key, states });
    }
  }

  function write(device: Owned, work: () => Promise<void>) {
    device.writes = device.writes.then(async () => {
      if (owned.get(device.key) !== device) return;
      try {
        await work();
      } catch (error) {
        // Said again whole at its next change.
        device.registered = null;
        device.reported.clear();
        ctx.log(`could not tell the core of ${device.key} (${String(error)})`);
      }
    });
  }

  function own(key: string, opened?: Opened) {
    const existing = owned.get(key);
    if (existing) return existing;
    const device: Owned = {
      key,
      registered: null,
      reported: new Map(),
      writes: Promise.resolve(),
      connection: undefined as unknown as Connection,
    };
    device.connection = createConnection({
      key,
      address: () => addressOf(key),
      password: () => ctx.secrets.get(passwordOf(key)),
      timings,
      log: (message) => ctx.log(`${key}: ${message}`),
      events: {
        changed: (snapshot) => write(device, () => sync(device, snapshot)),
        reachable: (reachable) =>
          write(device, () =>
            ctx.devices.report({
              key,
              availability: reachable ? "online" : "offline",
            }),
          ),
        locked: (locked) =>
          write(device, () =>
            ctx.devices.problem({ key, problem: locked ? "password" : null }),
          ),
      },
    });
    owned.set(key, device);
    if (opened) device.connection.adopt(opened);
    else device.connection.start();
    return device;
  }

  async function forget(key: string) {
    const device = owned.get(key);
    if (!device) return;
    owned.delete(key);
    await device.connection.stop();
    await device.writes;
  }

  function announcedAt(key: string) {
    const address = addressOf(key);
    if (!address) {
      throw new ActionError("not_found", "It isn't on the home's network");
    }
    return address;
  }

  return {
    async start() {
      const removed = new Set<string>();
      let loading = true;
      // Following first, so no removal falls between following and reading.
      await ctx.events.on("device.removed", async ({ device }) => {
        if (device.driver !== ctx.appId || !device.key) return;
        if (loading) removed.add(device.key);
        await forget(device.key);
        await ctx.secrets.delete(passwordOf(device.key));
        await listFound();
      });
      const mine = (await ctx.devices.list()).filter(
        (device): device is DeviceInfo & { key: string } =>
          device.driver === ctx.appId && typeof device.key === "string",
      );
      const kept = mine.filter((device) => !removed.has(device.key));
      await ctx.devices.present({ keys: kept.map((device) => device.key) });
      for (const device of kept) own(device.key);
      loading = false;
      await listFound();
    },

    async stop() {
      stopped = true;
      await Promise.all([...owned.keys()].map(forget));
    },

    async discovered({ found, lost }: DriverDiscovery) {
      for (const each of lost) {
        const was = sightings.get(each.name);
        sightings.delete(each.name);
        if (was && announced.get(was.key) === was) announced.delete(was.key);
      }
      for (const sighting of found) {
        const now = announcedOf(sighting);
        if (!now) continue;
        sightings.set(sighting.name, now);
        announced.set(now.key, now);
        owned.get(now.key)?.connection.seen();
      }
      await listFound();
    },

    async add({ key, answers }: DriverAdd): Promise<DriverAddResult> {
      if (owned.has(key)) return;
      const address = announcedAt(key);
      const typed = answers.password;
      const password =
        typed !== undefined ? typed : await ctx.secrets.get(passwordOf(key));
      let opened: Opened;
      try {
        opened = await connectOnce({ key, address, password, timings });
      } catch (error) {
        if (error instanceof DeviceChanged)
          return { refused: { refusal: "changed" } };
        if (error instanceof PasswordNeeded) return askPassword;
        if (error instanceof WrongPassword) return wrongPassword;
        ctx.log(`could not add ${key} (${String(error)})`);
        throw new Error("It didn't answer");
      }
      try {
        if (typed !== undefined) {
          await ctx.secrets.set(passwordOf(key), typed);
        }
        const registration = registrationOf(key, opened.snapshot);
        await ctx.devices.register(registration).catch((error: unknown) => {
          // Add says only that it failed, so the log says why.
          ctx.log(`could not register ${key} (${String(error)})`);
          throw error;
        });
        if (stopped) throw new Error("The app stopped as it was added");
        own(key, opened).registered = JSON.stringify(registration);
      } catch (error) {
        opened.session.close();
        throw error;
      }
      await listFound();
    },

    // Adding asks only for a password, which leaves nothing open.
    async cancelAdd() {},

    async repair({ key, answers }: DriverRepair): Promise<DriverRepairResult> {
      const device = owned.get(key);
      if (!device) throw new ActionError("not_found", "No such device");
      const password = answers.password ?? "";
      let opened: Opened;
      try {
        opened = await connectOnce({
          key,
          address: announcedAt(key),
          password,
          timings,
        });
      } catch (error) {
        if (error instanceof PasswordNeeded || error instanceof WrongPassword) {
          return {
            refused: { question: "password", refusal: "wrongPassword" },
          };
        }
        ctx.log(`could not repair ${key} (${String(error)})`);
        throw new Error("It didn't answer");
      }
      opened.session.close();
      await ctx.secrets.set(passwordOf(key), password);
      // Its connection clears the problem once it's back with the password.
      device.connection.renew();
    },

    // Its connection stops before the core forgets it; its password goes
    // with device.removed.
    async remove({ key }: DriverRemoval) {
      await forget(key);
    },

    async command(command: DriverCommand) {
      const device = owned.get(command.key);
      if (!device) {
        throw new ActionError("not_found", `No device ${command.key}`);
      }
      const snapshot = device.connection.snapshot;
      if (!snapshot) throw new Error("It isn't reachable");
      const part = partsOf(snapshot).find(
        (each) => each.capability.id === command.capability,
      );
      const calls =
        part && callsOf(part, command.command as Record<string, unknown>);
      if (!part || !calls) {
        throw new ActionError(
          "not_found",
          `No ${command.capability} on ${command.key} that takes it`,
        );
      }
      try {
        await device.connection.call(calls.send.method, calls.send.params);
      } catch (error) {
        if (error instanceof ShellyError) {
          throw new Error(`It refused: ${error.message}`);
        }
        throw error;
      }
      let status: unknown;
      try {
        status = await device.connection.call(
          calls.read.method,
          calls.read.params,
        );
      } catch (error) {
        ctx.log(
          `could not read ${part.component} of ${command.key} after a command (${String(error)})`,
        );
      }
      // Reported even where nothing changed, as when it already had the
      // target sent: the core waits for a report to confirm a command, and
      // sends it again without one.
      device.reported.delete(part.capability.id);
      device.connection.update(part.component, status);
    },
  };
}

export type Driver = ReturnType<typeof createDriver>;
