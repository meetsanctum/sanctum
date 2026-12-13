import { z } from "zod";

import { assertManaged, managedLabels } from "../docker-resources.js";
import { isNotFound, type DockerClientLike } from "../docker.js";

// Only the host chooses the wired interface and the two reserved addresses.
// An absent or malformed setting must leave the other services available.
const attachment = z.strictObject({
  parent: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,14}$/),
  ipv4: z.strictObject({
    subnet: z.cidrv4(),
    gateway: z.ipv4(),
    address: z.ipv4(),
  }),
  ipv6: z.strictObject({
    subnet: z.cidrv6(),
    gateway: z.ipv6(),
    address: z.ipv6(),
  }),
});
export type Macvlan = z.infer<typeof attachment>;

export function readMacvlan(value: string | undefined) {
  if (!value) return;
  try {
    return attachment.parse(JSON.parse(value));
  } catch {
    return;
  }
}

// Each service gets a separate link on the home network. Docker's automatic
// address allocation could collide with DHCP, so the holder uses fixed IPs.
export async function ensureMacvlan(
  docker: DockerClientLike,
  service: string,
  name: string,
  link: Macvlan,
) {
  const network = docker.getNetwork(name);
  const subnets = [link.ipv4, link.ipv6].map(({ subnet, gateway }) => ({
    Subnet: subnet,
    Gateway: gateway,
  }));
  let found;
  try {
    found = await network.inspect();
  } catch (error) {
    if (!isNotFound(error)) throw error;
    await docker.createNetwork({
      Name: name,
      Driver: "macvlan",
      EnableIPv6: true,
      Options: { parent: link.parent, macvlan_mode: "bridge" },
      IPAM: { Config: subnets },
      Labels: { ...managedLabels("service-lan"), "sanctum.service": service },
    });
    found = await network.inspect();
  }
  assertManaged({ name, labels: found.Labels }, "service-lan");
  const configured = found.IPAM?.Config ?? [];
  if (
    found.Labels?.["sanctum.service"] !== service ||
    found.Driver !== "macvlan" ||
    !found.EnableIPv6 ||
    found.Options?.parent !== link.parent ||
    found.Options.macvlan_mode !== "bridge" ||
    configured.length !== subnets.length ||
    !subnets.every((expected) =>
      configured.some(
        (actual) =>
          actual.Subnet === expected.Subnet &&
          actual.Gateway === expected.Gateway,
      ),
    )
  )
    throw new Error(`Wrong configuration for ${name}`);
  return found;
}
