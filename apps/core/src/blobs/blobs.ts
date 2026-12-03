import {
  ActionError,
  blobKeptMs,
  maxAppBlobBytes,
  maxAppBlobs,
  type BlobType,
  type DeviceInfo,
} from "@meetsanctum/app-sdk";
import { createHash } from "node:crypto";

import type { DeviceChange } from "../devices/devices.js";

// Blobs: bytes drivers hand the core, such as a picture of what a media
// player plays, kept by their SHA-256 so a device's state names one by its
// hash and clients fetch it (routes.ts). They live in the core's memory
// only, never on disk or in a backup, so a picture of what someone watched
// doesn't outlast the core. One lives while a device's reported state names
// it and a minute after: long enough for a driver to put a picture before
// the report that names it, and for a client to fetch one it has just seen
// named. The core tracks which pictures each device names in memory,
// starting with the devices in the home and following their changes.
// Each app keeps at most 16 MB in at most 128 blobs, and a put past either
// drops its oldest that nothing names, sooner than a minute if it must.
// An app's go when it's removed.
//
// The catalog: pictures by the address their source gives them, a media
// state's `artworkKey`, so players that play the same thing show the same
// picture whichever of them could hand it over. A report that names a key
// and a picture its app holds teaches the pair; one that names a key and no
// picture, or one that has gone, is filled from it, by the player's own
// app's picture first. Filling a player with another app's picture holds it
// for that app too, as if it had put the same bytes, so it counts against
// that app's caps; a fill never makes room by letting the app's own go, so
// an app at its caps gets none. Each key's first picture from an app stays
// while the app holds it, so a cover doesn't flicker between two sizes of
// itself, and goes with it, though a picture of its own takes the place of
// one it borrowed. The catalog is in memory like the pictures.

// How often the sweep runs, in ms.
const sweepEveryMs = 15_000;
// The most keys an app teaches under one of its pictures, so a driver that
// names a new address in every report can't grow the catalog.
const maxKeysPerPicture = 4;

type Kept = {
  type: BlobType;
  bytes: Uint8Array;
  // For each owner, when it put the picture or last stopped naming it.
  usedAtByApp: Map<string, number>;
};

/**
 * The pictures a device's media capabilities name, once per device, and the
 * keys they name.
 */
function artworkOf(device: DeviceInfo | null) {
  if (!device) return null;
  const hashes = new Set<string>();
  const keys = new Set<string>();
  for (const capability of device.capabilities) {
    if (capability.kind !== "media") continue;
    const media = capability.observed?.media;
    if (typeof media?.artwork === "string") hashes.add(media.artwork);
    if (typeof media?.artworkKey === "string") keys.add(media.artworkKey);
  }
  return hashes.size > 0 || keys.size > 0
    ? { app: device.driver, hashes, keys }
    : null;
}

export type Blobs = ReturnType<typeof createBlobs>;

export function createBlobs(options: {
  /** For tests: the core's clock. */
  now?: () => Date;
  log: (message: string) => void;
}) {
  // The minute is measured on a clock that only moves forward, so a host
  // whose time jumps, as a Pi's does when it first syncs, keeps a picture
  // its full minute.
  const now = options.now
    ? () => options.now!().getTime()
    : () => performance.now();
  const kept = new Map<string, Kept>();
  // Each app's blobs, so a put weighs only its own app's.
  const byApp = new Map<string, Map<string, Kept>>();
  // The pictures each device names, and how many of each app's devices
  // name each of its pictures.
  const names = new Map<string, NonNullable<ReturnType<typeof artworkOf>>>();
  const namedBy = new Map<string, Map<string, number>>();
  // Each key's picture by the app that taught it, whether the app only
  // borrowed it, and the keys each app taught under each of its pictures,
  // so they go with the picture.
  const catalog = new Map<
    string,
    Map<string, { hash: string; borrowed: boolean }>
  >();
  const taughtBy = new Map<string, Map<string, Set<string>>>();
  // The devices whose state names a key, by key.
  const keyedBy = new Map<string, Set<string>>();
  let timer: NodeJS.Timeout | undefined;

  const isNamed = (app: string, hash: string) =>
    namedBy.get(app)?.has(hash) ?? false;

  function updateArtwork(id: string, device: DeviceInfo | null) {
    const before = names.get(id);
    const after = artworkOf(device);
    for (const key of before?.keys ?? []) {
      const ids = keyedBy.get(key);
      ids?.delete(id);
      if (ids?.size === 0) keyedBy.delete(key);
    }
    for (const key of after?.keys ?? []) {
      keyedBy.set(key, (keyedBy.get(key) ?? new Set()).add(id));
    }
    const isSameApp = before?.app === after?.app;
    // A device that names only keys has no counts.
    const counts = before && namedBy.get(before.app);
    if (before && counts) {
      for (const hash of before.hashes) {
        if (isSameApp && after?.hashes.has(hash)) continue;
        const count = counts.get(hash)! - 1;
        if (count > 0) counts.set(hash, count);
        else {
          counts.delete(hash);
          // Its minute starts now.
          byApp.get(before.app)?.get(hash)?.usedAtByApp.set(before.app, now());
        }
      }
      if (counts.size === 0) namedBy.delete(before.app);
    }
    if (after) {
      const counts = namedBy.get(after.app) ?? new Map<string, number>();
      for (const hash of after.hashes) {
        if (isSameApp && before?.hashes.has(hash)) continue;
        counts.set(hash, (counts.get(hash) ?? 0) + 1);
      }
      if (counts.size > 0) namedBy.set(after.app, counts);
      names.set(id, after);
    } else {
      names.delete(id);
    }
  }

  function forget(hash: string, blob: Kept, app: string) {
    const taught = taughtBy.get(app);
    for (const key of taught?.get(hash) ?? []) untaught(app, key);
    taught?.delete(hash);
    if (taught?.size === 0) taughtBy.delete(app);
    blob.usedAtByApp.delete(app);
    if (blob.usedAtByApp.size === 0) kept.delete(hash);
    const own = byApp.get(app);
    own?.delete(hash);
    if (own?.size === 0) byApp.delete(app);
  }

  function untaught(app: string, key: string) {
    const entries = catalog.get(key);
    entries?.delete(app);
    if (entries?.size === 0) catalog.delete(key);
  }

  // Keeps bytes for an app by their hash, as put says; without `evict`, it
  // refuses rather than let the app's oldest go.
  function hold(
    app: string,
    hash: string,
    type: BlobType,
    bytes: Uint8Array,
    evict = true,
  ) {
    const at = now();
    const known = kept.get(hash);
    if (known?.usedAtByApp.has(app)) {
      known.usedAtByApp.set(app, at);
      return;
    }
    const own = [...(byApp.get(app) ?? [])].map(([hash, blob]) => ({
      hash,
      blob,
      usedAt: blob.usedAtByApp.get(app)!,
    }));
    let size = own.reduce(
      (total, { blob }) => total + blob.bytes.length,
      bytes.length,
    );
    let count = own.length + 1;
    const overLimit = () => size > maxAppBlobBytes || count > maxAppBlobs;
    if (overLimit()) {
      const unnamed = own.filter(({ hash }) => !isNamed(app, hash));
      const reclaimable = unnamed.reduce(
        (total, { blob }) => total + blob.bytes.length,
        0,
      );
      if (
        !evict ||
        size - reclaimable > maxAppBlobBytes ||
        count - unnamed.length > maxAppBlobs
      ) {
        throw new ActionError(
          "conflict",
          "The core keeps 16 MB or 128 of an app's pictures, and its devices name too many to make room",
        );
      }
      unnamed.sort((a, b) => a.usedAt - b.usedAt);
      for (const { hash, blob } of unnamed) {
        forget(hash, blob, app);
        size -= blob.bytes.length;
        count -= 1;
        if (!overLimit()) break;
      }
    }
    const blob = known ?? {
      type,
      bytes,
      usedAtByApp: new Map<string, number>(),
    };
    blob.usedAtByApp.set(app, at);
    kept.set(hash, blob);
    const mine = byApp.get(app) ?? new Map<string, Kept>();
    mine.set(hash, blob);
    byApp.set(app, mine);
  }

  // Teaches the catalog a key's picture, if the app holds it and hasn't
  // taught the key a picture already, or only one it borrowed; answers
  // whether it did.
  function learn(app: string, key: string, hash: string, borrowed = false) {
    if (!byApp.get(app)?.has(hash)) return false;
    const entries =
      catalog.get(key) ??
      new Map<string, { hash: string; borrowed: boolean }>();
    const was = entries.get(app);
    if (was && (borrowed || !was.borrowed || was.hash === hash)) return false;
    const taught = taughtBy.get(app) ?? new Map<string, Set<string>>();
    const keys = taught.get(hash) ?? new Set<string>();
    if (keys.size >= maxKeysPerPicture) return false;
    if (was) {
      const wasKeys = taught.get(was.hash);
      wasKeys?.delete(key);
      if (wasKeys?.size === 0) taught.delete(was.hash);
    }
    taught.set(hash, keys.add(key));
    taughtBy.set(app, taught);
    catalog.set(key, entries.set(app, { hash, borrowed }));
    return true;
  }

  function sweep() {
    const at = now();
    for (const [hash, blob] of kept) {
      for (const [app, usedAt] of blob.usedAtByApp) {
        if (!isNamed(app, hash) && at - usedAt >= blobKeptMs) {
          forget(hash, blob, app);
        }
      }
    }
  }

  return {
    /**
     * Keeps an app's blob, already checked (blobOf), and answers its hash.
     * The same bytes give the same hash and share storage, but count for
     * each app that put them. Past an app's 16 MB or 128 blobs, its oldest
     * blobs that none of its devices name go if that makes room for the new
     * one.
     */
    put(app: string, type: BlobType, bytes: Uint8Array): string {
      const hash = createHash("sha256").update(bytes).digest("hex");
      hold(app, hash, type, bytes);
      return hash;
    },

    /**
     * A report names a key and a picture: teaches the catalog the pair if
     * the app holds that picture. Answers whether the key gained a picture,
     * so the players waiting for it can be filled.
     */
    learn: (app: string, key: string, hash: string) => learn(app, key, hash),

    /**
     * The picture for a key, for a player of the app's that names the key
     * and no picture: the app's own first, else another app's that fits in
     * the app's caps without letting any of its own go, which the app then
     * holds too. Apple Home Devices only takes pictures from its own
     * driver. Null where there is none.
     */
    fill(app: string, key: string): string | null {
      const entries = catalog.get(key);
      if (!entries) return null;
      const own = entries.get(app);
      if (own) return own.hash;
      // Public Apple cover addresses are easy for another driver to copy.
      if (app === "sanctum.apple-home-devices") return null;
      for (const { hash } of entries.values()) {
        const blob = kept.get(hash)!;
        try {
          hold(app, hash, blob.type, blob.bytes, false);
        } catch (error) {
          if (error instanceof ActionError) continue;
          throw error;
        }
        learn(app, key, hash, true);
        return hash;
      }
      return null;
    },

    /** The devices whose state names a key. */
    keyed(key: string): string[] {
      return [...(keyedBy.get(key) ?? [])];
    },

    /** A blob by its hash, for a client, or null once it has gone. */
    get(hash: string): { type: BlobType; bytes: Uint8Array } | null {
      const blob = kept.get(hash);
      return blob ? { type: blob.type, bytes: blob.bytes } : null;
    },

    /** A device changed or became visible or hidden. */
    deviceChanged({ id, after }: DeviceChange) {
      updateArtwork(id, after);
    },

    /** An app was removed: what it put goes with it. */
    removeApp(app: string) {
      for (const [hash, blob] of byApp.get(app) ?? []) {
        forget(hash, blob, app);
      }
    },

    /**
     * Starts the sweep, as a step of starting, from the devices as they are
     * then: what changes after comes as events.
     */
    start(devices: readonly DeviceInfo[]) {
      for (const device of devices) updateArtwork(device.id, device);
      timer = setInterval(() => {
        try {
          sweep();
        } catch (error) {
          options.log(`blobs: the sweep failed (${String(error)})`);
        }
      }, sweepEveryMs);
      timer.unref();
    },

    /** Stops the sweep and lets every blob go, as a step of stopping. */
    close() {
      clearInterval(timer);
      timer = undefined;
      kept.clear();
      byApp.clear();
      names.clear();
      namedBy.clear();
      catalog.clear();
      taughtBy.clear();
      keyedBy.clear();
    },

    /** Runs the sweep now, as its timer would. */
    sweep,
  };
}
