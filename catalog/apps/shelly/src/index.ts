import {
  defineApp,
  discoverPermission,
  lanPermission,
} from "@meetsanctum/app-sdk";

import { createDriver, type Driver, type DriverOptions } from "./driver.js";
import { shellyService } from "./sightings.js";
import { inEachLanguage } from "./words.js";

// The Shelly driver app: brings Shelly's Gen2 and later devices on the
// home's network into the core's Devices: a Wall Display as a thermostat
// with its temperature, humidity and light level, a relay as a switch, and
// any other as a device Sanctum can't use yet. It finds them by what they
// announce on mDNS and keeps a WebSocket to each, over Shelly's own local
// API on port 80. A device with a password is added with it, kept as a
// secret.

export type { DriverOptions } from "./driver.js";

/** The app, with timings a test may shorten. */
export function createShellyApp(options: DriverOptions = {}) {
  let driver: Driver | undefined;

  function running() {
    if (!driver) throw new Error("The Shelly app is not running");
    return driver;
  }

  return defineApp({
    id: "sanctum.shelly",
    name: inEachLanguage((words) => words.name),
    version: "0.1.0",
    core: "^2.1.0",
    summary: inEachLanguage((words) => words.summary),
    icon: { glyph: "toggle-right", color: "graphite" },
    // Shelly's blue.
    backdrop: { from: "#0B3B66", to: "#2D8CDB" },
    permissions: [
      {
        id: "devices.register",
        reason: inEachLanguage((words) => words.devicesReason),
        needed: true,
      },
      {
        id: discoverPermission(shellyService),
        reason: inEachLanguage((words) => words.findReason),
        needed: true,
      },
      {
        id: lanPermission(80),
        reason: inEachLanguage((words) => words.lanReason),
        needed: true,
      },
    ],
    actions: [],
    events: [],
    async start(ctx) {
      const started = createDriver(ctx, options);
      driver = started;
      try {
        await started.start();
      } catch (error) {
        if (driver === started) driver = undefined;
        await started.stop();
        throw error;
      }
    },
    async stop() {
      await driver?.stop();
      driver = undefined;
    },
    driver: {
      async command(_ctx, command) {
        await running().command(command);
      },
      async discovered(_ctx, discovery) {
        await running().discovered(discovery);
      },
      async add(_ctx, add) {
        return running().add(add);
      },
      async cancelAdd() {
        await running().cancelAdd();
      },
      async repair(_ctx, repair) {
        return running().repair(repair);
      },
      async remove(_ctx, removal) {
        await running().remove(removal);
      },
      questions: {
        password: {
          label: inEachLanguage((words) => words.password.label),
          kind: "secret",
          help: inEachLanguage((words) => words.password.help),
          refusals: {
            wrongPassword: inEachLanguage(
              (words) => words.password.wrongPassword,
            ),
          },
        },
      },
      addLater: ["password"],
      addHelp: inEachLanguage((words) => words.addHelp),
      refusals: {
        changed: inEachLanguage((words) => words.refusals.changed),
      },
      problems: {
        password: {
          words: inEachLanguage((words) => words.problems.password.words),
          repair: {
            help: inEachLanguage((words) => words.problems.password.help),
            asks: ["password"],
          },
        },
      },
    },
  });
}

export default createShellyApp();
