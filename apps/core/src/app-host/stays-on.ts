import {
  deviceTypeTraits,
  type DeviceInfo,
  type DriverStaysOn,
} from "@meetsanctum/app-sdk";

import type { InstalledApp } from "./installed.js";

// A fridge, a freezer, a router or another always-on device is shown as one
// so that nothing turns it off by accident, and a power cut shouldn't either:
// each driver that can set how its devices start (driver.staysOn) hears every
// one of its devices that stays on, as it starts and each time one joins or
// leaves them, and has those start on and every other one start as it did
// before. A call that fails is tried again with what is current then, and a
// driver that starts again hears them all again.

const againMs = 30_000;

type Told = {
  entry: InstalledApp;
  runId: number;
  // What it last took in, as JSON; null until it has.
  sent: string | null;
  lastError?: string;
  isPending: boolean;
  retry?: NodeJS.Timeout;
};

const sets = (entry: InstalledApp) =>
  entry.manifest.driver?.hooks.includes("staysOn") === true;

// The parts it is switched by, while it stays on.
function switchedBy(device: DeviceInfo) {
  if (!deviceTypeTraits(device.type).staysOn) return null;
  const parts = device.capabilities
    .filter((each) => each.kind === "switch" || each.kind === "light")
    .map((each) => each.id);
  return parts.length > 0 ? parts : null;
}

/**
 * Whether a device's change may change what its driver hears: it joins or
 * leaves those that stay on, or what switches it does.
 */
export function changesStaysOn(
  before: DeviceInfo | null,
  after: DeviceInfo | null,
) {
  const of = (device: DeviceInfo | null) =>
    device ? JSON.stringify(switchedBy(device)) : "null";
  return of(before) !== of(after);
}

export function createStaysOnHandOut(options: {
  installed: ReadonlyMap<string, InstalledApp>;
  accepts: (entry: InstalledApp) => boolean;
  devices: {
    ofDriver(driver: string): DeviceInfo[];
    keysOf(driver: string): ReadonlyMap<string, string>;
  };
  staysOn: (appId: string, staysOn: DriverStaysOn) => Promise<void>;
  log: (message: string) => void;
  againMs?: number;
}) {
  const { installed, log } = options;
  const told = new Map<string, Told>();
  let isClosed = false;

  function forget(appId: string) {
    clearTimeout(told.get(appId)?.retry);
    told.delete(appId);
  }

  function isCurrent(appId: string, state: Told) {
    return (
      !isClosed &&
      told.get(appId) === state &&
      installed.get(appId) === state.entry &&
      state.entry.runId === state.runId
    );
  }

  function staysOnOf(appId: string): DriverStaysOn {
    const keys = options.devices.keysOf(appId);
    return {
      devices: options.devices.ofDriver(appId).flatMap((device) => {
        const capabilities = switchedBy(device);
        const key = keys.get(device.id);
        return capabilities && key
          ? [{ key, device: device.id, capabilities }]
          : [];
      }),
    };
  }

  async function tell(appId: string, state: Told) {
    while (isCurrent(appId, state)) {
      const staysOn = staysOnOf(appId);
      const sent = JSON.stringify(staysOn);
      if (sent === state.sent) break;
      try {
        await options.staysOn(appId, staysOn);
        if (!isCurrent(appId, state)) return;
        state.sent = sent;
        state.lastError = undefined;
      } catch (error) {
        if (!isCurrent(appId, state)) return;
        state.sent = null;
        const message = error instanceof Error ? error.message : String(error);
        if (message !== state.lastError) {
          log(
            `apps: ${appId} didn't take in which devices stay on (${message})`,
          );
          state.lastError = message;
        }
        state.retry = setTimeout(() => {
          state.retry = undefined;
          sync();
        }, options.againMs ?? againMs);
        state.retry.unref();
        break;
      }
    }
    state.isPending = false;
  }

  function sync() {
    if (isClosed) return;
    for (const appId of told.keys()) {
      if (!installed.has(appId)) forget(appId);
    }
    for (const entry of installed.values()) {
      const appId = entry.app.id;
      if (!sets(entry) || !options.accepts(entry)) {
        forget(appId);
        continue;
      }
      let state = told.get(appId);
      if (state?.entry !== entry || state.runId !== entry.runId) {
        forget(appId);
        state = { entry, runId: entry.runId, sent: null, isPending: false };
        told.set(appId, state);
      }
      if (state.isPending || state.retry) continue;
      state.isPending = true;
      void tell(appId, state);
    }
  }

  return {
    sync,
    close() {
      isClosed = true;
      for (const appId of told.keys()) forget(appId);
    },
  };
}
