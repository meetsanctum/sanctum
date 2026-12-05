import {
  coreContainerName,
  hasDisplayPort,
  portAvailable,
  publishedDisplayPort,
} from "./core-container.js";
import { inspectContainer, type DockerClientLike } from "./docker.js";

// Wall displays, turned on and off by the household from the core. The core
// runs on Docker's bridge network, so its display port reaches the home only
// if its container publishes it, which a container gets only when it is
// created: turning displays on or off saves the choice and has the reconcile
// loop recreate the core with the port or without it, a restart of a few
// seconds. Turning them on first checks that no other program holds the
// port, as Home Assistant might.

export type DisplaysRefusal =
  // Another program holds the port.
  | "port_taken"
  // An update owns the core's container just now.
  | "busy"
  // This host publishes no display port, as a stack that gives none.
  | "unavailable";

export class DisplaysError extends Error {
  constructor(readonly code: DisplaysRefusal) {
    super(
      code === "port_taken"
        ? "Another program uses the display port"
        : code === "busy"
          ? "An update is running"
          : "This host serves no wall displays",
    );
  }
}

export function createDisplays(options: {
  docker: DockerClientLike;
  save: (on: boolean) => Promise<void>;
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
    async set(on: boolean) {
      const port = publishedDisplayPort();
      if (port === null) throw new DisplaysError("unavailable");
      if (await options.busy()) throw new DisplaysError("busy");
      if (on) {
        // The core that serves the port already holds it.
        const core = await inspectContainer(docker, coreContainerName);
        const serving = core ? hasDisplayPort(core) : false;
        if (!serving && !(await available(port))) {
          throw new DisplaysError("port_taken");
        }
      }
      await options.save(on);
      setTimeout(options.apply, options.applyAfterMs ?? 1_000).unref?.();
    },
  };
}

export type Displays = ReturnType<typeof createDisplays>;
