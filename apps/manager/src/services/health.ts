import type { ContainerInfo } from "../docker.js";
import type { ServiceDefinition } from "./registry.js";
import type { ServiceStatus } from "./services.js";

export type Observed = Omit<ServiceStatus, "name" | "apps" | "core">;

function isRunning(container: ContainerInfo) {
  return container.State.Running && !container.State.Restarting;
}

export function isUnresponsive(
  container: ContainerInfo,
  definition: ServiceDefinition,
) {
  const health = container.State.Health;
  return (
    definition.readyWhenHealthy &&
    isRunning(container) &&
    health?.Status === "unhealthy" &&
    (!definition.setupHealthOutput ||
      health.Log?.at(-1)?.Output.trim() !== definition.setupHealthOutput)
  );
}

export function observe(
  container: ContainerInfo,
  definition: ServiceDefinition,
): Observed {
  const running = isRunning(container);
  const unhealthy = isUnresponsive(container, definition);
  const ready =
    !definition.readyWhenHealthy ||
    container.State.Health?.Status === "healthy";
  return {
    state: !running || unhealthy ? "failed" : ready ? "running" : "starting",
    ...(!running && {
      problem: `It is ${container.State.Status ?? "not running"}`,
    }),
    ...(unhealthy && { problem: "It stopped answering" }),
    image: container.Config.Image,
    restarts: container.RestartCount ?? 0,
  };
}
