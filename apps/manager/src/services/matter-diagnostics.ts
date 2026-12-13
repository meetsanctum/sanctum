import { z } from "zod";

import type { DockerClientLike } from "../docker.js";
import { inspectService } from "./containers.js";
import { observe } from "./health.js";
import { validServiceNetwork, type ServiceLan } from "./lan.js";
import type { Macvlan } from "./macvlan.js";
import { findService } from "./registry.js";
import type { ServiceStatus } from "./services.js";
import type { ServicesStateStore } from "./state.js";

const multicast = z.enum(["observed", "quiet", "blocked", "unavailable"]);
const count = z.int().min(0).max(1024);
const report = z.strictObject({
  ipv6: z.enum(["configured", "missing"]),
  multicast: z.strictObject({ ipv4: multicast, ipv6: multicast }),
  thread: z.enum(["seen", "not-seen", "unknown"]),
  routes: z
    .strictObject({
      selected: count,
      outsideNetwork: count,
      unreachable: count,
    })
    .nullable(),
});

// An exec dies with the holder on revocation. A separate container could
// keep using its network namespace after Docker removes the holder.
async function probe(docker: DockerClientLike, id: string, link: Macvlan) {
  const abortSignal = AbortSignal.timeout(6000);
  const holder = docker.getContainer(id);
  if (!holder.exec) throw new Error("Missing service diagnostics");
  const command = await holder.exec({
    Cmd: [
      "sh",
      "-c",
      'exec "$@" 2>/dev/null',
      "sh",
      "timeout",
      "5",
      "node",
      "matter-probe.ts",
      link.ipv6.address,
      link.ipv6.subnet,
    ],
    User: "65534:65534",
    AttachStdout: true,
    Tty: true,
    abortSignal,
  });
  const stream = await command.start({ Tty: true, abortSignal });
  let output = "";
  for await (const chunk of stream) {
    output += chunk;
    if (output.length > 1024) throw new Error("Invalid diagnostic response");
  }
  return report.parse(JSON.parse(output));
}

export function matterDiagnostics(
  docker: DockerClientLike,
  store: ServicesStateStore,
  current: (name: string, lan: ServiceLan) => Promise<string | undefined>,
  status: (name: string) => ServiceStatus,
) {
  const name = "matter-server";
  async function check() {
    const definition = findService(name);
    const lan = definition?.lan;
    const initial = status(name).state;
    if (
      !definition ||
      !lan ||
      !validServiceNetwork(definition, store.current())
    )
      return { service: initial, network: "inactive" };
    if (!lan.macvlan) return { service: initial, network: "unconfigured" };
    const authorized = () => validServiceNetwork(definition, store.current());
    let service = initial;
    try {
      const holder = await current(name, lan);
      const server = await inspectService(docker, name);
      if (server) service = observe(server, definition).state;
      else if (service === "running") service = "failed";
      if (
        !holder ||
        !authorized() ||
        (server && server.HostConfig.NetworkMode !== "container:" + holder)
      )
        return { service, network: "inactive" };
      const result = await probe(docker, holder, lan.macvlan);
      const latest = await inspectService(docker, name);
      if (
        holder !== (await current(name, lan)) ||
        !authorized() ||
        server?.Id !== latest?.Id ||
        server?.State.StartedAt !== latest?.State.StartedAt
      )
        return { service: status(name).state, network: "inactive" };
      if (latest) service = observe(latest, definition).state;
      return { service, network: "checked", ...result };
    } catch {
      return {
        service: authorized() ? service : status(name).state,
        network: authorized() ? "unavailable" : "inactive",
      };
    }
  }

  let pending: ReturnType<typeof check> | undefined;
  return () =>
    (pending ??= check().finally(() => {
      pending = undefined;
    }));
}
