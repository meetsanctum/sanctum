import {
  defineAction,
  defineApp,
  isNotReady,
  NotReady,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import { createBridge, type Bridge, type BridgeOptions } from "./bridge.js";
import { inEachLanguage, waitingForBridge } from "./words.js";

// The Zigbee driver app: brings the lights, switches, remotes and sensors
// Zigbee2MQTT knows into the core's Devices, through the Drivers contract,
// moves lights' brightness while a remote is held, lets new devices join
// while the core's pairing flow asks it to, removes the devices the core
// removes, changes motion sensors' settings, updates their firmware over the
// air and asks them how they are when someone asks. The manager runs
// Zigbee2MQTT and the broker as services for it (services:zigbee2mqtt); the
// app connects with the broker account the core hands it.

export type { BridgeOptions } from "./bridge.js";

/** The app, with timings a test may shorten. */
export function createZigbeeApp(options: BridgeOptions = {}) {
  let bridge: Bridge | undefined;

  function running() {
    if (!bridge) {
      throw new Error("The Zigbee app is not running");
    }
    return bridge;
  }

  const status = defineAction({
    id: "zigbee.status",
    title: inEachLanguage((words) => words.statusAction),
    tier: "read",
    input: z.object({}),
    output: z.object({
      broker: z.enum(["connecting", "connected", "disconnected"]),
      bridge: z.enum(["online", "offline", "unknown"]),
      firmware: z.string().nullable(),
      joinUntil: z.string().nullable(),
    }),
    async run() {
      return running().status();
    },
  });

  return defineApp({
    id: "sanctum.zigbee",
    name: inEachLanguage((words) => words.name),
    // 0.2.0: letting devices join is the core's pairing flow, not an action.
    // 0.3.0: firmware updates over the air and Check connection.
    // 0.4.0: remotes' holds and releases, and moving lights while held.
    // 0.5.0: motion sensors, their light level and their settings.
    // 0.6.0: contact sensors.
    // 0.7.0: a battery its device says is low.
    // 0.10.0: no page of its own; the shell draws its default page.
    // 0.11.0: its manifest in English and German.
    // 0.12.0: what stays on starts on after a power cut, in its own database.
    version: "0.12.2",
    core: "^2.1.0",
    summary: inEachLanguage((words) => words.summary),
    icon: { glyph: "radio-tower", color: "graphite" },
    // Zigbee's red.
    backdrop: { from: "#9A0230", to: "#EB0443" },
    permissions: [
      {
        id: "services:zigbee2mqtt",
        reason: inEachLanguage((words) => words.serviceReason),
        needed: true,
      },
      {
        id: "devices.register",
        reason: inEachLanguage((words) => words.devicesReason),
        needed: true,
      },
    ],
    migrations: "migrations",
    actions: [status],
    events: [],
    // Returns once it has Zigbee2MQTT's device list, every device the core
    // will take registered and those here said, so a new version that can't
    // reach its devices isn't kept. Until then it says it's waiting for
    // Zigbee2MQTT, as the manager may still be starting it, and the core
    // tries again; it keeps nothing running from a start that didn't finish.
    async start(ctx) {
      const started = createBridge(ctx, options);
      bridge = started;
      try {
        await started.open().catch((error: unknown) => {
          ctx.log(
            `could not connect (${error instanceof Error ? error.message : String(error)})`,
          );
          throw new NotReady(waitingForBridge());
        });
        await started.listed();
      } catch (error) {
        if (bridge === started) bridge = undefined;
        await started.close();
        if (!isNotReady(error)) {
          ctx.log(
            `did not start (${error instanceof Error ? error.message : String(error)})`,
          );
        }
        throw error;
      }
    },
    // Its broker session goes on; what the core missed meanwhile is said again.
    async resume() {
      await bridge?.resume();
    },
    async stop() {
      const stopping = bridge;
      bridge = undefined;
      await stopping?.close();
    },
    driver: {
      async command(_ctx, command) {
        await running().command(command);
      },
      async move(_ctx, move) {
        await running().move(move);
      },
      pairing: {
        async open(_ctx, { seconds }) {
          // Zigbee allows at most 254 seconds at a time.
          return running().permitJoin(Math.min(Math.max(seconds, 1), 254));
        },
        async close() {
          await running().permitJoin(0);
        },
      },
      async remove(_ctx, removal) {
        await running().remove(removal);
      },
      firmware: {
        check: async (_ctx, device) => running().checkFirmware(device),
        update: async (_ctx, device) => running().updateFirmware(device),
        stop: async (_ctx, device) => running().stopFirmware(device),
      },
      async probe(_ctx, device) {
        await running().probe(device);
      },
      async identify(_ctx, device) {
        await running().identify(device);
      },
      async staysOn(_ctx, staysOn) {
        await running().staysOn(staysOn);
      },
    },
  });
}

export default createZigbeeApp();
