import {
  coreContainerName,
  hasDisplayPort,
  hasHomeAssistantPort,
  portAvailable,
  publishedDisplayPort,
  publishedHomeAssistantPort,
} from "./core-container.js";
import { inspectContainer, type DockerClientLike } from "./docker.js";

// Wall displays, turned on and off by the household from the core. The core
// runs on Docker's bridge network, so its display port reaches the home only
// if its container publishes it, which a container gets only when it is
// created: turning displays on or off saves the choice and has the reconcile
// loop recreate the core with the port or without it, a restart of a few
// seconds. Turning them on first checks that no other program holds the
// port. Home Assistant compatibility publishes Home Assistant's port onto the
// same one, for displays that connect only to Home Assistant; it's on only
// while displays are, and turning it on checks that port too, which Home
// Assistant itself holds where it runs on the same machine.

export type DisplaysRefusal =
  // Another program holds the port.
  | "port_taken"
  // Another program holds Home Assistant's port.
  | "home_assistant_port_taken"
  // An update owns the core's container just now.
  | "busy"
  // This host publishes no display port, as a stack that gives none.
  | "unavailable";

export class DisplaysError extends Error {
  constructor(readonly code: DisplaysRefusal) {
    super(
      code === "port_taken"
        ? "Another program uses the display port"
        : code === "home_assistant_port_taken"
          ? "Another program uses Home Assistant's port"
          : code === "busy"
            ? "An update is running"
            : "This host serves no wall displays",
    );
  }
}

export function createDisplays(options: {
  docker: DockerClientLike;
  save: (choice: { on: boolean; homeAssistant: boolean }) => Promise<void>;
  // Whether something else owns the core's container now.
  busy: () => Promise<boolean>;
  // Recreates the core as the saved choice says.
  apply: () => void;
  portAvailable?: (port: number) => Promise<boolean>;
  // How long after answering the core goes, so the answer reaches it first.
  applyAfterMs?: number;
}) {
  const { docker } = options;
  const available =
    options.portAvailable ?? ((port: number) => portAvailable(docker, port));

  return {
    // Home Assistant compatibility goes off with displays.
    async set(on: boolean, homeAssistant = false) {
      const port = publishedDisplayPort();
      const assistantPort = publishedHomeAssistantPort();
      if (port === null) throw new DisplaysError("unavailable");
      if (on && homeAssistant && assistantPort === null) {
        throw new DisplaysError("unavailable");
      }
      if (await options.busy()) throw new DisplaysError("busy");
      if (on) {
        // The core that serves a port already holds it.
        const core = await inspectContainer(docker, coreContainerName);
        const serving = core ? hasDisplayPort(core) : false;
        if (!serving && !(await available(port))) {
          throw new DisplaysError("port_taken");
        }
        const answering = core ? hasHomeAssistantPort(core) : false;
        if (homeAssistant && !answering && !(await available(assistantPort!))) {
          throw new DisplaysError("home_assistant_port_taken");
        }
      }
      await options.save({ on, homeAssistant: on && homeAssistant });
      setTimeout(options.apply, options.applyAfterMs ?? 1_000).unref?.();
    },
  };
}

export type Displays = ReturnType<typeof createDisplays>;
