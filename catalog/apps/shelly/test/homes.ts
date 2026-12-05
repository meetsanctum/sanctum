import { createDriverCore, type DriverCore } from "@meetsanctum/app-testkit";
import { afterEach, expect } from "vitest";

import type { Timings } from "../src/connection.js";
import { createShellyApp } from "../src/index.js";
import { FakeShelly, recording } from "./fake-shelly.js";

// Homes for the tests: a test core running the app against fake Shellys
// replaying the home's own recordings, each stopped once its test ends.

export const timings = {
  answerMs: 500,
  offlineMs: 150,
  firstPauseMs: 20,
  longestPauseMs: 100,
  refreshMs: 60_000,
};

export type Home = { core: DriverCore; devices: FakeShelly[] };

const homes: Home[] = [];

afterEach(async () => {
  for (const home of homes.splice(0)) {
    try {
      await home.core.stop();
    } finally {
      home.core.close();
      await Promise.all(home.devices.map((device) => device.stop()));
    }
    expect(home.core.refused).toEqual([]);
  }
});

let made = 0;

/** A device playing one of the recordings, with an id of its own. */
export async function shelly(name: string) {
  made += 1;
  const recorded = recording(name);
  const id = String(recorded.deviceInfo.id).replace(
    /[0-9A-Fa-f]{2}$/,
    made.toString(16).padStart(2, "0"),
  );
  return new FakeShelly(recorded, { id }).start();
}

/** A home with the app running, the devices announced on its network. */
export async function home(...devices: FakeShelly[]): Promise<Home> {
  return homeWithTimings({}, ...devices);
}

export async function homeWithTimings(
  overrides: Partial<Timings>,
  ...devices: FakeShelly[]
): Promise<Home> {
  const core = createDriverCore(
    createShellyApp({ timings: { ...timings, ...overrides } }),
  );
  await core.start();
  await core.discovered({
    found: devices.map((device) => device.sighting()),
    lost: [],
  });
  const made = { core, devices };
  homes.push(made);
  return made;
}

/** Adds a device that has no password, as someone pressing Add. */
export async function added(core: DriverCore, device: FakeShelly) {
  const attempt = await core.startAdd(device.key);
  expect(attempt.state).toEqual({ kind: "done" });
  await core.until(
    () => core.registered.has(device.key),
    `${device.key} registered`,
  );
}

/** Waits until a changed state reaches the core after reconnecting. */
export async function connected(
  core: DriverCore,
  device: FakeShelly,
  capability: string,
  state: Record<string, unknown>,
) {
  await core.until(
    () =>
      JSON.stringify(core.latest(device.key, capability)) ===
      JSON.stringify(state),
    `${device.key} reports its state after reconnecting`,
  );
}
