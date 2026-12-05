import type { SetWallDisplays, WallDisplays } from "@meetsanctum/auth-protocol";

import type { ChangedBy, RecordActivity } from "../activity/activity.js";
import { ManagerUnavailable } from "../manager.js";
import { relay, SystemError } from "../system/errors.js";

// Whether wall displays may connect: the display port, served over plain
// HTTP, open or not. The manager keeps the choice and publishes the port,
// which takes recreating the core's container, so the core starts again with
// the port open or closed a moment after it asks, and tells every client
// first, as Restart does. Turning displays off closes the port and with it
// every display's connection; their tokens work nowhere else, so they wait
// until displays are on again. Home Assistant compatibility, on only while
// displays are, publishes Home Assistant's port onto the display port too,
// for displays that connect only to Home Assistant. Each change goes in the
// activity log.

export type DisplaysManager = {
  setDisplays(on: boolean, homeAssistant: boolean): Promise<void>;
};

export function createDisplays(options: {
  manager: Partial<DisplaysManager>;
  record: RecordActivity;
  // The port this core serves displays on, and the one the host publishes
  // it at; none while displays are off.
  port?: number;
  publishedPort?: number;
  // Home Assistant's port as the host publishes it; none while
  // compatibility is off.
  homeAssistantPort?: number;
  // Tells every client the core is about to restart.
  announce: () => void;
}) {
  const { manager, record } = options;
  const on = options.port !== undefined;
  const homeAssistant = on && options.homeAssistantPort !== undefined;

  return {
    status(): WallDisplays {
      return {
        on,
        port: on ? (options.publishedPort ?? options.port!) : null,
        homeAssistantPort: homeAssistant ? options.homeAssistantPort! : null,
      };
    },

    async set(by: ChangedBy, choice: SetWallDisplays) {
      const next = {
        on: choice.on,
        homeAssistant: choice.on && (choice.homeAssistant ?? homeAssistant),
      };
      // What the activity log says: displays going on or off, or else
      // compatibility, which goes off with them unsaid.
      const action =
        next.on !== on || next.homeAssistant === homeAssistant
          ? next.on
            ? "displays.on"
            : "displays.off"
          : next.homeAssistant
            ? "displays.home-assistant.on"
            : "displays.home-assistant.off";
      try {
        await relay(async () => {
          if (!manager.setDisplays) throw new ManagerUnavailable();
          await manager.setDisplays(next.on, next.homeAssistant);
        });
      } catch (error) {
        if (error instanceof SystemError) {
          record({ action, outcome: "refused", reason: error.code, ...by });
        }
        throw error;
      }
      record({ action, outcome: "ok", ...by });
      if (next.on !== on || next.homeAssistant !== homeAssistant) {
        options.announce();
      }
    },
  };
}

export type Displays = ReturnType<typeof createDisplays>;
