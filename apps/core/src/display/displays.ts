import type { WallDisplays } from "@meetsanctum/auth-protocol";

import type { ChangedBy, RecordActivity } from "../activity/activity.js";
import { ManagerUnavailable } from "../manager.js";
import { relay, SystemError } from "../system/errors.js";

// Whether wall displays may connect: the display port, served over plain
// HTTP, open or not. The manager keeps the choice and publishes the port,
// which takes recreating the core's container, so the core starts again with
// the port open or closed a moment after it asks, and tells every client
// first, as Restart does. Turning displays off closes the port and with it
// every display's connection; their tokens work nowhere else, so they wait
// until displays are on again. Each change goes in the activity log.

export type DisplaysManager = {
  setDisplays(on: boolean): Promise<void>;
};

export function createDisplays(options: {
  manager: Partial<DisplaysManager>;
  record: RecordActivity;
  // The port this core serves displays on, and the one the host publishes
  // it at; none while displays are off.
  port?: number;
  publishedPort?: number;
  // Tells every client the core is about to restart.
  announce: () => void;
}) {
  const { manager, record } = options;
  const on = options.port !== undefined;

  return {
    status(): WallDisplays {
      return {
        on,
        port: on ? (options.publishedPort ?? options.port!) : null,
      };
    },

    async set(by: ChangedBy, next: boolean) {
      const action = next ? "displays.on" : "displays.off";
      try {
        await relay(async () => {
          if (!manager.setDisplays) throw new ManagerUnavailable();
          await manager.setDisplays(next);
        });
      } catch (error) {
        if (error instanceof SystemError) {
          record({ action, outcome: "refused", reason: error.code, ...by });
        }
        throw error;
      }
      record({ action, outcome: "ok", ...by });
      if (next !== on) options.announce();
    },
  };
}

export type Displays = ReturnType<typeof createDisplays>;
