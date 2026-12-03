import {
  ActionError,
  type AppContext,
  type DeviceInfo,
  type DriverAdd,
  type DriverAddResult,
  type DriverCommand,
  type DriverDiscovery,
  type DriverRepair,
  type DriverRepairResult,
  type DriverRemoval,
  type FoundReport,
} from "@meetsanctum/app-sdk";

import {
  createBoxes,
  NotAllowed,
  Unreachable,
  type Boxes,
  type Player,
  type PlayerEndpoint,
} from "./boxes.js";
import { logText } from "./connection.js";
import { isHomePodName, modelName } from "./models.js";
import {
  createPairings,
  type BoxKeys,
  type PairingOptions,
} from "./pairing.js";
import { createSightings, type Box } from "./sightings.js";
import {
  createSpeaker,
  speakerRegistrationOf,
  type Speaker,
  type SpeakerTimings,
} from "./speaker.js";
import {
  createTv,
  isCurrent,
  mediaId,
  registrationOf,
  type Tv,
  type TvTimings,
  type Volume,
} from "./tv.js";

// The Apple Home Devices driver. It keeps no list of its boxes: they are the
// core's record of what it added, read with the key each was added by (the
// box's AirPlay device id), and each Apple TV's keys from pairing are a
// secret of its own. A HomePod pairs afresh on every connection, so it
// keeps the address and port confirmed during Add. Only Apple TVs can
// use their pairing keys to verify an endpoint announced later.

export type DriverOptions = {
  boxes?: Boxes;
  timings?: Partial<TvTimings & SpeakerTimings>;
  random?: () => number;
  now?: () => number;
  pairing?: PairingOptions;
};

/** The secret that keeps a box's pairing keys or its confirmed endpoint. */
export const secretOf = (key: string) => `box:${key}`;

const isKeys = (value: unknown): value is BoxKeys => {
  const keys = (value ?? {}) as Partial<BoxKeys>;
  const fine = (part: unknown) =>
    typeof part === "object" &&
    part !== null &&
    ["clientId", "clientLTSK", "clientLTPK", "serverLTPK", "serverId"].every(
      (field) => typeof (part as Record<string, unknown>)[field] === "string",
    );
  return fine(keys.airplay) && fine(keys.companion);
};

export function createDriver(ctx: AppContext, options: DriverOptions = {}) {
  const boxes = options.boxes ?? createBoxes();
  const sightings = createSightings();
  const pairings = createPairings(boxes, options.pairing);
  const owned = new Map<string, Tv | Speaker>();
  let stopped = false;

  async function keysOf(key: string): Promise<BoxKeys | null> {
    const kept = await ctx.secrets.get(secretOf(key));
    if (!kept) return null;
    try {
      const keys: unknown = JSON.parse(kept);
      return isKeys(keys) ? keys : null;
    } catch {
      return null;
    }
  }

  function logFailure(message: string, error: unknown) {
    ctx.log(
      logText(message) +
        ": " +
        logText(error instanceof Error ? error.message : String(error)),
    );
  }

  function own(device: {
    key: string;
    name: string;
    model: string;
    volume: Volume;
  }) {
    const tv = createTv({
      ctx,
      ...device,
      boxes,
      timings: options.timings,
      random: options.random,
      now: options.now,
    });
    owned.set(device.key, tv);
    const seen = sightings.boxes().get(device.key);
    tv.seen(seen?.kind === "tv" ? seen : null);
    return tv;
  }

  function ownSpeaker(device: { key: string; name: string; model: string }) {
    const speaker = createSpeaker({
      ctx,
      ...device,
      boxes,
      timings: options.timings,
      random: options.random,
      now: options.now,
    });
    owned.set(device.key, speaker);
    return speaker;
  }

  async function speakerAt(device: {
    key: string;
    name: string;
    model: string;
  }): Promise<PlayerEndpoint | null> {
    const kept = await ctx.secrets.get(secretOf(device.key));
    if (!kept) return null;
    try {
      const { address, airplayPort } = JSON.parse(
        kept,
      ) as Partial<PlayerEndpoint>;
      if (
        typeof address === "string" &&
        address.length > 0 &&
        typeof airplayPort === "number" &&
        Number.isInteger(airplayPort) &&
        airplayPort > 0 &&
        airplayPort <= 65535
      ) {
        return {
          deviceId: device.key.toUpperCase(),
          name: device.name,
          model: device.model,
          address,
          airplayPort,
        };
      }
    } catch {
      // Ignore invalid stored endpoints.
    }
    return null;
  }

  async function forget(key: string) {
    const tv = owned.get(key);
    owned.delete(key);
    await tv?.stop();
  }

  // Every box Add devices lists: those seen that the home hasn't added.
  async function listFound() {
    if (stopped) return;
    const found: FoundReport[] = [];
    for (const [key, box] of sightings.boxes()) {
      if (owned.has(key)) continue;
      found.push({
        key,
        name: box.name,
        description: modelName(box.model),
        type: "media-player",
        shownAs: box.kind === "homepod" ? "speaker" : "tv",
      });
    }
    await ctx.devices.found(found.slice(0, 64)).catch((error: unknown) => {
      ctx.log(`Couldn't list the boxes found: ${String(error)}`);
    });
  }

  function boxOf(key: string): Box {
    const box = sightings.boxes().get(key);
    if (!box)
      throw new ActionError("not_found", "It isn't on the home's network");
    return box;
  }

  // A HomePod pairs without a code, so adding it is connecting once: the
  // Home app's speaker access may refuse it.
  async function addSpeaker(
    key: string,
    box: Box & { kind: "homepod" },
  ): Promise<DriverAddResult> {
    let opened: Player;
    try {
      opened = await boxes.play(box, null);
    } catch (error) {
      if (error instanceof NotAllowed) {
        return { refused: { refusal: "speakerAccess" } };
      }
      if (error instanceof Unreachable) {
        return { refused: { refusal: "speakerUnreachable" } };
      }
      throw error;
    }
    const device = { key, name: box.name, model: modelName(box.model) };
    const secret = secretOf(key);
    try {
      await ctx.secrets.set(
        secret,
        JSON.stringify({ address: box.address, airplayPort: box.airplayPort }),
      );
      try {
        await ctx.devices.register(speakerRegistrationOf(device));
      } catch (error) {
        // A lost response may still have registered the speaker.
        const devices = await ctx.devices.list().catch(() => null);
        if (
          !devices?.some(
            (each) => each.driver === ctx.appId && each.key === key,
          )
        ) {
          if (devices) {
            await ctx.secrets.delete(secret).catch((failure: unknown) => {
              logFailure(
                "Couldn't remove the unused speaker endpoint",
                failure,
              );
            });
          }
          throw error;
        }
      }
      if (stopped) throw new Error("The driver stopped during setup");
      ownSpeaker(device).start(box, opened);
    } catch (error) {
      opened.close();
      throw error;
    }
    await listFound();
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
        await ctx.secrets.delete(secretOf(device.key));
        await listFound();
      });
      const mine = (await ctx.devices.list()).filter(
        (device): device is DeviceInfo & { key: string } =>
          device.driver === ctx.appId && typeof device.key === "string",
      );
      const kept = mine.filter((device) => !removed.has(device.key));
      await ctx.devices.present({ keys: kept.map((device) => device.key) });
      for (const device of kept) {
        const media = device.capabilities.find(
          (capability) =>
            capability.kind === "media" && capability.id === mediaId,
        );
        if (isHomePodName(device.model ?? "")) {
          const description = {
            key: device.key,
            name: device.driverName ?? device.name,
            model: device.model!,
          };
          const at = await speakerAt(description);
          if (stopped || removed.has(device.key)) continue;
          const speaker = ownSpeaker(description);
          if (
            media?.kind !== "media" ||
            media.features.volume !== "level" ||
            !isCurrent(media.features)
          ) {
            speaker.outdated();
          }
          speaker.start(at);
          continue;
        }
        const keys = await keysOf(device.key);
        const box = own({
          key: device.key,
          name: device.driverName ?? device.name,
          model: device.model ?? "Apple TV",
          volume:
            media?.kind === "media" && media.features.volume === "steps"
              ? "steps"
              : null,
        });
        // A TV added before playback was taken gets it now.
        if (media?.kind !== "media" || !isCurrent(media.features)) {
          box.outdated();
        }
        box.start(keys);
        if (!keys) {
          try {
            await ctx.devices.problem({
              key: device.key,
              problem: "pairingLost",
            });
          } catch (error) {
            logFailure("Couldn't report lost pairing for " + box.name, error);
          }
        }
      }
      loading = false;
      await listFound();
    },

    async stop() {
      stopped = true;
      pairings.closeAll();
      for (const key of [...owned.keys()]) await forget(key);
    },

    async discovered(discovery: DriverDiscovery) {
      const changed = sightings.take(discovery);
      const now = sightings.boxes();
      for (const key of changed) {
        const box = owned.get(key);
        const seen = now.get(key);
        if (box?.kind === "tv" && seen?.kind === "tv") {
          box.seen(seen, seen.name, modelName(seen.model));
        }
      }
      await listFound();
    },

    async add(add: DriverAdd): Promise<DriverAddResult> {
      if (owned.has(add.key)) return;
      const box = boxOf(add.key);
      if (box.kind === "homepod") return addSpeaker(add.key, box);
      return pairings.step(add.key, box, add, async (keys, pairedAt) => {
        const secret = secretOf(add.key);
        const device = {
          key: add.key,
          name: box.name,
          model: modelName(box.model),
          volume: null,
        };
        await ctx.secrets.set(secret, JSON.stringify(keys));
        try {
          await ctx.devices.register(registrationOf(device));
        } catch (error) {
          // If the answer was lost, keep the keys for a device the core added.
          const devices = await ctx.devices.list().catch(() => null);
          if (
            !devices?.some(
              (each) => each.driver === ctx.appId && each.key === add.key,
            )
          ) {
            if (devices) {
              await ctx.secrets.delete(secret).catch((failure: unknown) => {
                logFailure("Couldn't remove unused pairing keys", failure);
              });
            }
            throw error;
          }
        }
        const added = own(device);
        added.start(keys, pairedAt);
        await listFound();
      });
    },

    async cancelAdd({ key, attempt }: { key: string; attempt: string }) {
      pairings.cancel(key, attempt);
    },

    async repair(repair: DriverRepair): Promise<DriverRepairResult> {
      const box = owned.get(repair.key);
      if (!box) throw new ActionError("not_found", `No device ${repair.key}`);
      if (box.kind === "speaker") {
        throw new ActionError(
          "not_found",
          "A HomePod has no pairing to repair",
        );
      }
      const seen = boxOf(repair.key);
      if (seen.kind !== "tv") {
        throw new ActionError(
          "not_found",
          "The TV isn't on the home's network",
        );
      }
      const answer = await pairings.step(
        repair.key,
        seen,
        repair,
        async (keys, pairedAt) => {
          await ctx.secrets.set(secretOf(repair.key), JSON.stringify(keys));
          box.rekey(keys, pairedAt);
          await ctx.devices.problem({ key: repair.key, problem: null });
        },
      );
      // Repairing asks nothing that ends it with a refusal of adding.
      if (answer && "refused" in answer && !("asks" in answer)) {
        const { question, refusal } = answer.refused;
        if (question === undefined) {
          throw new Error(
            refusal === "notAllowed"
              ? `${box.name} didn't let Sanctum pair`
              : `${box.name} couldn't be reached`,
          );
        }
        return { refused: { question, refusal } };
      }
      return answer;
    },

    async cancelRepair({ key, attempt }: { key: string; attempt: string }) {
      pairings.cancel(key, attempt);
    },

    // Removing a device drops its connections and stored pairing keys or
    // endpoint. An Apple TV lists its pairing until it's removed in tvOS.
    async remove({ key }: DriverRemoval) {
      await forget(key);
      await ctx.secrets.delete(secretOf(key));
      await listFound();
    },

    async command(command: DriverCommand) {
      const box = owned.get(command.key);
      if (!box) throw new ActionError("not_found", `No device ${command.key}`);
      if (command.kind !== "media" || command.capability !== mediaId) {
        throw new ActionError("not_found", `No ${command.capability} on it`);
      }
      await box.command(command.command);
    },
  };
}

export type Driver = ReturnType<typeof createDriver>;
