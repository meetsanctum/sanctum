import {
  isActionError,
  type Actor,
  type AppContext,
  type AppDefinition,
  type DriverCommand,
  type DriverDevice,
  type DriverAdd,
  type DriverCancelAdd,
  type DriverCancelRepair,
  type DriverMove,
  type DriverDiscovery,
  type DriverRemoval,
  type DriverRepair,
  type DriverStaysOn,
  type StaticManifest,
} from "@meetsanctum/app-sdk";
import type { AppStorage } from "@meetsanctum/app-sdk/storage";

import { ActionCallError, TimedOut, withTimeout } from "./errors.js";
import { announceRule, deviceCommandRule, type Gate } from "./gate.js";

// What Devices asks of driver apps, the Drivers contract: their devices'
// commands, moving a light while a remote's button is held, letting new
// devices join, removing one, firmware, asking a device how it is, repairing
// one, adding one it found and having those that stay on start on after a
// power cut. Only a driver that takes calls gets them: one that is paused or
// stopped is unavailable for them.

// Adding a device may give it its key first, then reach it again with it, and
// a step of repairing one that asks may pair with it again.
const addWithinMs = 60_000;

// Ending an attempt that asks closes what the driver opened for it.
const cancelWithinMs = 10_000;

// What a device's turn holds on to (devices/turns.ts).
type Hold = (running: Promise<unknown>) => void;

type Driving = {
  app: AppDefinition;
  manifest: StaticManifest;
  storage: AppStorage;
  runId: number;
};

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function createDriverCalls<Entry extends Driving>(options: {
  installed: ReadonlyMap<string, Entry>;
  // Whether the app takes calls now.
  accepts: (entry: Entry) => boolean;
  permit: Gate["permit"];
  // Waits for one that's on its way back, answering whether it came in time.
  arrives: (entry: Entry) => Promise<boolean>;
  // A context for app code, acting as `actor`.
  contextFor: (
    entry: Entry,
    actor: Actor,
    storage: ReturnType<AppStorage["call"]>,
    options: { withinMs: number },
  ) => AppContext;
  // Counts a call under way until it settles, so a stop lets it finish.
  track: <T>(entry: Entry, call: Promise<T>) => Promise<T>;
  timeoutMs: number;
  log: (message: string) => void;
}) {
  const { installed, accepts, timeoutMs, log } = options;

  function driving(driverId: string) {
    const entry = installed.get(driverId);
    return entry && accepts(entry) ? entry : undefined;
  }

  // Hands a driver app one of the contract's calls, as `actor`, with a
  // timeout. A refusal reaches the caller with its code; anything else the
  // driver throws is its failure, which is logged, by its words unless the
  // call carries answers they could repeat. A call may take longer than
  // most, and `hold` is handed the driver's own work, which goes on after
  // its time is up until it answers or its connection is dropped.
  async function toDriver<T>(
    driverId: string,
    actor: Actor,
    what: string,
    call: (
      driver: NonNullable<AppDefinition["driver"]>,
      ctx: AppContext,
      manifest: StaticManifest,
    ) => Promise<T>,
    {
      quiet = false,
      withinMs: callMs = timeoutMs,
      hold,
      run,
    }: {
      quiet?: boolean;
      withinMs?: number;
      hold?: (running: Promise<unknown>) => void;
      run?: number;
    } = {},
  ): Promise<T> {
    const deadline = Date.now() + callMs;
    let entry = driving(driverId);
    if (!entry && run === undefined) {
      const waiting = installed.get(driverId);
      if (waiting && (await options.arrives(waiting))) entry = waiting;
    }
    const driver = entry?.app.driver;
    const withinMs = deadline - Date.now();
    if (
      !entry ||
      !driver ||
      installed.get(driverId) !== entry ||
      !accepts(entry) ||
      (run !== undefined && entry.runId !== run) ||
      withinMs <= 0
    ) {
      throw new ActionCallError("unavailable");
    }
    const storage = entry.storage.call();
    const ctx = options.contextFor(entry, actor, storage, { withinMs });
    try {
      const running = Promise.resolve().then(() => {
        if (
          run !== undefined &&
          (installed.get(driverId) !== entry ||
            !accepts(entry) ||
            entry.runId !== run)
        ) {
          throw new ActionCallError("unavailable");
        }
        return call(driver, ctx, entry.manifest);
      });
      hold?.(running);
      return await options.track(entry, withTimeout(running, withinMs));
    } catch (error) {
      if (error instanceof ActionCallError) {
        throw error;
      }
      if (isActionError(error)) {
        throw new ActionCallError(error.code);
      }
      log(
        `apps: ${driverId} did not ${what} (${error instanceof TimedOut ? "timed out" : quiet ? "failed" : message(error)})`,
      );
      throw new ActionCallError(
        error instanceof TimedOut ? "timeout" : "app_failed",
      );
    } finally {
      storage.end();
    }
  }

  function pairingOf(driver: NonNullable<AppDefinition["driver"]>) {
    if (!driver.pairing) {
      throw new ActionCallError("unavailable");
    }
    return driver.pairing;
  }

  return {
    // Hands a command to the driver app that brings the device, as the
    // actor behind it. It resolves once the driver has sent it on; the
    // device's report confirms it.
    deliver(
      driverId: string,
      command: DriverCommand,
      actor: Actor,
      beforeSending?: () => void,
    ) {
      return toDriver(driverId, actor, "take a command", (driver, ctx) => {
        // The household may have changed access while the driver was starting.
        if (actor.kind === "assistant-run") {
          options.permit(
            actor,
            command.kind === "audio" &&
              ("announce" in command.command ||
                "announcementFetched" in command.command)
              ? announceRule
              : deviceCommandRule(command.kind),
          );
        }
        beforeSending?.();
        return driver.command(ctx, command);
      });
    },

    // Has a driver move one of its lights, or stop it, as while a remote's
    // button is held (holds.ts).
    move(driverId: string, move: DriverMove, actor: Actor) {
      return toDriver(driverId, actor, "move a light", (driver, ctx) => {
        if (!driver.move) {
          throw new ActionCallError("unavailable");
        }
        return driver.move(ctx, move);
      });
    },

    // Whether a driver app takes calls and can move its lights.
    canMove(driverId: string) {
      return Boolean(driving(driverId)?.app.driver?.move);
    },

    // The driver apps that take calls and can let new devices join.
    pairingDrivers() {
      return [...installed.values()].flatMap((entry) =>
        accepts(entry) && entry.app.driver?.pairing ? [entry.app.id] : [],
      );
    },

    // The driver apps that take calls and add the devices they find.
    findingDrivers() {
      return [...installed.values()].flatMap((entry) =>
        accepts(entry) && entry.app.driver?.add ? [entry.app.id] : [],
      );
    },

    openPairing(driverId: string, seconds: number, actor: Actor) {
      return toDriver(driverId, actor, "let devices join", (driver, ctx) =>
        pairingOf(driver).open(ctx, { seconds }),
      );
    },

    closePairing(driverId: string, actor: Actor) {
      return toDriver(
        driverId,
        actor,
        "stop letting devices join",
        (driver, ctx) => pairingOf(driver).close(ctx),
      );
    },

    // Has the driver take one of its devices off its network. A driver
    // that cannot is unavailable for it, as one that is not running is.
    removeDevice(
      driverId: string,
      removal: DriverRemoval,
      actor: Actor,
      hold?: Hold,
    ) {
      return toDriver(
        driverId,
        actor,
        "remove a device",
        (driver, ctx) => {
          if (!driver.remove) {
            throw new ActionCallError("unavailable");
          }
          return driver.remove(ctx, removal);
        },
        { hold },
      );
    },

    // Hands a driver someone's firmware check, update or stop for one of
    // its devices. A driver that cannot is unavailable for it.
    firmware(
      driverId: string,
      hook: "check" | "update" | "stop",
      device: DriverDevice,
      actor: Actor,
    ) {
      return toDriver(driverId, actor, `${hook} firmware`, (driver, ctx) => {
        if (!driver.firmware) {
          throw new ActionCallError("unavailable");
        }
        return driver.firmware[hook](ctx, device);
      });
    },

    // Has a driver ask one of its devices how it is now.
    probe(driverId: string, device: DriverDevice, actor: Actor) {
      return toDriver(driverId, actor, "ask a device", (driver, ctx) => {
        if (!driver.probe) {
          throw new ActionCallError("unavailable");
        }
        return driver.probe(ctx, device);
      });
    },

    // Has a driver have one of its devices show itself, as a light blinks.
    identify(driverId: string, device: DriverDevice, actor: Actor) {
      return toDriver(
        driverId,
        actor,
        "have a device show itself",
        (driver, ctx) => {
          if (!driver.identify) {
            throw new ActionCallError("unavailable");
          }
          return driver.identify(ctx, device);
        },
      );
    },

    // Hands a driver every one of its devices that stays on, as itself.
    staysOn(driverId: string, staysOn: DriverStaysOn) {
      return toDriver(
        driverId,
        { kind: "app", id: driverId },
        "keep devices on after a power cut",
        (driver, ctx) => {
          if (!driver.staysOn) {
            throw new ActionCallError("unavailable");
          }
          return driver.staysOn(ctx, staysOn);
        },
      );
    },

    // Hands a driver what changed on the home's network of what it looks
    // for, as itself.
    discovered(driverId: string, discovery: DriverDiscovery) {
      return toDriver(
        driverId,
        { kind: "app", id: driverId },
        "take in what was found",
        (driver, ctx) => {
          if (!driver.discovered) {
            throw new ActionCallError("unavailable");
          }
          return driver.discovered(ctx, discovery);
        },
      );
    },

    // Hands a driver someone's answers to add one of the devices it found,
    // with a minute to do it. A failure is logged without its words, which
    // could repeat an answer.
    add(
      driverId: string,
      add: DriverAdd,
      actor: Actor,
      hold: Hold,
      withinMs: number | undefined,
      run: number,
    ) {
      return toDriver(
        driverId,
        actor,
        "add a device",
        (driver, ctx) => {
          if (!driver.add) {
            throw new ActionCallError("unavailable");
          }
          return driver.add(ctx, add);
        },
        { quiet: true, withinMs: withinMs ?? addWithinMs, hold, run },
      );
    },

    // Hands a driver someone's answers to set one of its devices right. A
    // failure is logged without its words, which could repeat an answer. A
    // step of a repair that asks (`withinMs` given) may take as long as
    // adding's.
    repair(
      driverId: string,
      repair: DriverRepair,
      actor: Actor,
      hold: Hold,
      withinMs: number | undefined,
      run: number | undefined,
    ) {
      return toDriver(
        driverId,
        actor,
        "repair a device",
        (driver, ctx, manifest) => {
          if (!driver.repair) {
            throw new ActionCallError("unavailable");
          }
          // The installed version can change while a one-shot repair waits.
          const problems = manifest.driver?.problems ?? {};
          if (
            run === undefined &&
            Object.hasOwn(problems, repair.problem) &&
            problems[repair.problem]!.repair?.later?.length
          ) {
            throw new ActionCallError("unavailable");
          }
          return driver.repair(ctx, repair);
        },
        { quiet: true, hold, run, ...(withinMs ? { withinMs } : {}) },
      );
    },

    // Has a driver close what it opened for adding or repairing a device
    // that asked, quietly, as an earlier answer could be in its words.
    cancelAdd(
      driverId: string,
      cancel: DriverCancelAdd,
      actor: Actor,
      hold: Hold,
      run: number,
    ) {
      return toDriver(
        driverId,
        actor,
        "stop adding a device",
        (driver, ctx) => {
          if (!driver.cancelAdd) {
            throw new ActionCallError("unavailable");
          }
          return driver.cancelAdd(ctx, cancel);
        },
        { quiet: true, withinMs: cancelWithinMs, hold, run },
      );
    },

    cancelRepair(
      driverId: string,
      cancel: DriverCancelRepair,
      actor: Actor,
      hold: Hold,
      run: number,
    ) {
      return toDriver(
        driverId,
        actor,
        "stop repairing a device",
        (driver, ctx) => {
          if (!driver.cancelRepair) {
            throw new ActionCallError("unavailable");
          }
          return driver.cancelRepair(ctx, cancel);
        },
        { quiet: true, withinMs: cancelWithinMs, hold, run },
      );
    },
  };
}
