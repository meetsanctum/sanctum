import { createDriverCore, type DriverCore } from "@meetsanctum/app-testkit";
import { boxedDriver } from "@meetsanctum/app-testkit/boxed-driver";
import type { CapabilityKind } from "@meetsanctum/app-sdk";
import { fileURLToPath } from "node:url";

import { createEsphomeApp } from "../src/index.js";
import { FakeDevice, newKey, type FakeDeviceOptions } from "./fake-device.js";
import { entitiesOf, keyOf, nextMac } from "./support.js";

// Homes for the tests: the testkit's core with ESPHome running in it,
// with timings short enough for a test, and the fake devices it hears of.

export const migrationsFolder = fileURLToPath(
  new URL("../migrations", import.meta.url),
);

// Short enough for a test to see a device go offline and come back.
export const timings = {
  pingMs: 200,
  offlineMs: 300,
  firstPauseMs: 20,
  longestPauseMs: 100,
  connectMs: 1_000,
  askAgainMs: 150,
};

// With the box program's path in SANCTUM_BOX the app is its bundle in a real
// box: `pnpm test:box`.
const program = process.env.SANCTUM_BOX;

export function app(overrides: Partial<typeof timings> = {}) {
  const options = { timings: { ...timings, ...overrides } };
  const made = createEsphomeApp(options);
  if (!program) return made;
  return boxedDriver({
    program,
    packageDir: fileURLToPath(new URL("..", import.meta.url)),
    entry: "test/box-entry.ts",
    options,
    app: made,
  });
}

/** A home with ESPHome running, and the devices it hears of. */
export async function startHome(
  timingOverrides?: Partial<typeof timings>,
  options?: Pick<
    NonNullable<Parameters<typeof createDriverCore>[1]>,
    "beforeReport" | "beforeListenReply"
  >,
) {
  const devices: FakeDevice[] = [];
  const core = createDriverCore(app(timingOverrides), {
    migrationsFolder,
    ...options,
  });
  await core.start();
  return {
    core,
    devices,
    /** A device on the home's network, which ESPHome hears announced. */
    async plugIn(
      options: Partial<FakeDeviceOptions> & { kind?: CapabilityKind } = {},
    ) {
      const { kind = "switch", ...rest } = options;
      const device = await FakeDevice.start({
        name: `device-${devices.length + 1}`,
        mac: nextMac(),
        psk: newKey(),
        ...entitiesOf(kind),
        ...rest,
      });
      devices.push(device);
      await announce(core, device);
      return device;
    },
    async stop() {
      await core.stop();
      core.close();
      await Promise.all(devices.map((device) => device.stop()));
    },
  };
}

/** Has the network announce a device again, as after it changed. */
export async function announce(core: DriverCore, device: FakeDevice) {
  await core.discovered({ found: [device.sighting()], lost: [] });
}

/** Adds a device the home found, with its key when it has one. */
export async function add(core: DriverCore, device: FakeDevice) {
  const key = keyOf(device.options.mac);
  await core.add(key, device.psk ? { key: device.psk } : {});
  return key;
}

/** Waits until the core sees a device online, from when on it takes commands. */
export async function online(core: DriverCore, device: FakeDevice) {
  const key = keyOf(device.options.mac);
  await core.until(() => core.availability.get(key) === "online", "online");
}

/**
 * Waits until an added speaker is online and its voice requests are
 * followed, which begins while the driver still sets it up.
 */
export async function ready(core: DriverCore, device: FakeDevice) {
  await core.until(() => device.voiceFollowed, "its requests followed");
  await online(core, device);
}
