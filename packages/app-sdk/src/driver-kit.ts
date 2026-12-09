import type { AppContext } from "./context.js";
import type { DeviceInfo } from "./devices.js";
import { maxFound, type FoundReport } from "./found-devices.js";

// What drivers that add the devices they find on the home's network share:
// taking on their own devices as they start, and saying which devices they
// found. Neither keeps a list of its own: a driver's devices are the core's
// record of what it added, read with the key each was added by.

/** One of the driver's own devices, as the core lists it to the driver. */
export type OwnDevice = DeviceInfo & { key: string };

/**
 * Takes on the driver's own devices as it starts. It follows their removal
 * before it reads them, so no removal falls between the two; says which
 * are here; and hands each to `take`, but one removed meanwhile. `removed`
 * runs for each of its devices removed, while it starts and after, until
 * the app stops. If removal happens during `take`, `removed` runs again
 * once `take` settles to release anything it took on meanwhile.
 */
export async function takeOwnDevices(
  ctx: Pick<AppContext, "appId" | "events" | "devices">,
  hooks: {
    take(device: OwnDevice): void | Promise<void>;
    removed(device: OwnDevice): void | Promise<void>;
  },
): Promise<void> {
  const removedWhileStarting = new Set<string>();
  let starting = true;
  const isOwn = (device: DeviceInfo): device is OwnDevice =>
    device.driver === ctx.appId &&
    typeof device.key === "string" &&
    device.key.length > 0;

  await ctx.events.on("device.removed", async ({ device }) => {
    if (!isOwn(device)) return;
    if (starting) removedWhileStarting.add(device.key);
    await hooks.removed(device);
  });
  const kept = (await ctx.devices.list())
    .filter(isOwn)
    .filter((device) => !removedWhileStarting.has(device.key));
  await ctx.devices.present({ keys: kept.map((device) => device.key) });
  try {
    for (const device of kept) {
      if (removedWhileStarting.has(device.key)) continue;
      try {
        await hooks.take(device);
      } finally {
        if (removedWhileStarting.has(device.key)) await hooks.removed(device);
      }
    }
  } finally {
    starting = false;
  }
}

/**
 * The list of devices the driver found that Add devices shows, sent to the
 * core one list at a time, in order, each at most `maxFound` long, from
 * what `build` returns as it's sent. A list that fails is logged; the next
 * one says it all again. Nothing is sent once it stops.
 */
export function createFoundList(
  ctx: Pick<AppContext, "devices" | "log">,
  build: () => FoundReport[] | Promise<FoundReport[]>,
) {
  let listing = Promise.resolve();
  let stopped = false;
  return {
    /** Sends the list as it is now, once those before it are sent. */
    list(): Promise<void> {
      listing = listing
        .then(async () => {
          if (stopped) return;
          const found = (await build()).slice(0, maxFound);
          await ctx.devices.found(found);
        })
        .catch((error: unknown) => {
          ctx.log(`could not list the devices found (${String(error)})`);
        });
      return listing;
    },
    /** Sends no more lists, and settles once the one under way is sent. */
    stop(): Promise<void> {
      stopped = true;
      return listing;
    },
  };
}

export type FoundList = ReturnType<typeof createFoundList>;
