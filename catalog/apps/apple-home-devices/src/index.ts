import {
  defineApp,
  discoverPermission,
  lanPermission,
  lanRangePermission,
  lanRangePorts,
} from "@meetsanctum/app-sdk";

import { createDriver, type Driver, type DriverOptions } from "./driver.js";
import { airplayCode, companionCode } from "./pairing.js";
import { airplayService, companionService } from "./sightings.js";
import { inEachLanguage, type AppleHomeDevicesWords } from "./words.js";

// The Apple Home Devices driver app: brings Apple TVs and HomePods into the
// core's Devices as media players, shown as TVs and speakers, showing what
// they play and taking playback, and power and volume. It finds them by what
// they announce, AirPlay and Companion. It adds an Apple TV with the two
// codes the TV shows, one after the other: AirPlay's, then Companion's,
// which the TV keeps for about 35 seconds. It keeps a Companion connection
// to each TV for power and volume steps, and while the TV is awake a player
// connection, MRP over AirPlay, for what plays. A HomePod has no screen for
// a code: it pairs afresh without one on its player connection, the only
// one it has, which also carries its volume.

export type { DriverOptions } from "./driver.js";

// AirPlay's port, where pairing starts; Companion's and the other
// connections a TV hands out lie in the range of ports for a session.
const airplayPort = 7000;

const code = {
  label: inEachLanguage((words) => words.code.label),
  kind: "code" as const,
  length: 4,
};
const wrongCode = inEachLanguage((words) => words.code.wrongCode);
const refusal = (id: keyof AppleHomeDevicesWords["refusals"]) =>
  inEachLanguage((words) => words.refusals[id]);

/** The app, with what a test may stand in. */
export function createAppleHomeDevicesApp(options: DriverOptions = {}) {
  let driver: Driver | undefined;

  function running() {
    if (!driver) throw new Error("The Apple Home Devices app is not running");
    return driver;
  }

  return defineApp({
    id: "sanctum.apple-home-devices",
    name: inEachLanguage((words) => words.name),
    // 0.4.0: its manifest in English and German. 0.4.1: a HomePod that keeps
    // changing its output opens without its volume rather than not at all.
    // 0.4.2: what a HomePod plays, as the library reads its reports. 0.4.3: on
    // apple-home-connect 0.4.0, which changes nothing the app shows or does.
    // 0.4.4: a HomePod says the AirPlay session it plays in. 0.4.5: a HomePod
    // leaves its AirPlay session alone.
    version: "0.4.5",
    core: "^2.1.0",
    summary: inEachLanguage((words) => words.summary),
    icon: { glyph: "tv", color: "graphite" },
    // Amber, as Apple's Home app.
    backdrop: { from: "#B45309", to: "#FFB340" },
    permissions: [
      {
        id: "devices.register",
        reason: inEachLanguage((words) => words.devicesReason),
        needed: true,
      },
      {
        id: discoverPermission(airplayService),
        reason: inEachLanguage((words) => words.findReason),
        needed: true,
      },
      {
        id: discoverPermission(companionService),
        reason: inEachLanguage((words) => words.findReason),
        needed: true,
      },
      {
        id: lanPermission(airplayPort),
        reason: inEachLanguage((words) => words.pairReason),
        needed: true,
      },
      {
        id: lanRangePermission(lanRangePorts.from, lanRangePorts.to),
        reason: inEachLanguage((words) => words.pairReason),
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
      async cancelAdd(_ctx, cancel) {
        await running().cancelAdd(cancel);
      },
      async repair(_ctx, repair) {
        return running().repair(repair);
      },
      async cancelRepair(_ctx, cancel) {
        await running().cancelRepair(cancel);
      },
      async remove(_ctx, removal) {
        await running().remove(removal);
      },
      questions: {
        [airplayCode]: {
          ...code,
          help: inEachLanguage((words) => words.code.shown),
          refusals: { wrongCode },
        },
        [companionCode]: {
          ...code,
          help: inEachLanguage((words) => words.code.next),
          lasts: {
            seconds: 35,
            again: inEachLanguage((words) => words.code.again),
          },
          refusals: {
            wrongCode,
            expired: inEachLanguage((words) => words.code.expired),
          },
        },
      },
      addLater: [airplayCode, companionCode],
      addHelp: inEachLanguage((words) => words.addHelp),
      refusals: {
        notAllowed: refusal("notAllowed"),
        unreachable: refusal("unreachable"),
        speakerUnreachable: refusal("speakerUnreachable"),
        speakerAccess: refusal("speakerAccess"),
      },
      problems: {
        pairingLost: {
          words: inEachLanguage((words) => words.pairingLost.words),
          repair: {
            help: inEachLanguage((words) => words.pairingLost.help),
            asks: [],
            later: [airplayCode, companionCode],
          },
        },
      },
    },
  });
}

export default createAppleHomeDevicesApp();
