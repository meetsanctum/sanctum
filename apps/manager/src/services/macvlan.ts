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

function normalizeAddress(address: string) {
  if (!address.includes(":")) return z.ipv4().parse(address);
  z.ipv6().parse(address);
  if (address.includes("%")) throw new Error("Scoped address is not supported");
  return new URL(`http://[${address}]/`).hostname.slice(1, -1);
}

function addressValue(address: string): bigint {
  if (!address.includes(":"))
    return address.split(".").reduce((n, part) => (n << 8n) | BigInt(part), 0n);
  const [left, right] = address
    .split("::")
    .map((part) => (part ? part.split(":") : []));
  const parts = right
    ? [
        ...left!,
        ...Array<string>(8 - left!.length - right.length).fill("0"),
        ...right,
      ]
    : left!;
  return BigInt("0x" + parts.map((part) => part.padStart(4, "0")).join(""));
}

function normalizeSubnet(subnet: string) {
  if (subnet.includes(":")) z.cidrv6().parse(subnet);
  else z.cidrv4().parse(subnet);
  const [address, size] = subnet.split("/");
  return `${normalizeAddress(address!)}/${Number(size)}`;
}

function parseMacvlan(value: unknown): Macvlan {
  const link = attachment.parse(value);
  for (const [family, bits] of [
    [link.ipv4, 32],
    [link.ipv6, 128],
  ] as const) {
    family.subnet = normalizeSubnet(family.subnet);
    family.address = normalizeAddress(family.address);
    family.gateway = normalizeAddress(family.gateway);
    const [subnet, size] = family.subnet.split("/");
    const shift = BigInt(bits - Number(size));
    const network = addressValue(subnet!);
    const address = addressValue(family.address);
    const gateway = addressValue(family.gateway);
    const prefix = Number(size);
    // Private IPv4, unique-local and link-local IPv6 match the service firewall.
    const privatePrefix =
      bits === 32
        ? (prefix >= 8 && network >> 24n === 10n) ||
          (prefix >= 12 && network >> 20n === 0xac1n) ||
          (prefix >= 16 && network >> 16n === 0xc0a8n)
        : (prefix >= 7 && network >> 121n === 0x7en) ||
          (prefix >= 10 && network >> 118n === 0x3fan);
    const broadcast = network | ((1n << shift) - 1n);
    if (
      !privatePrefix ||
      (network >> shift) << shift !== network ||
      address >> shift !== network >> shift ||
      gateway >> shift !== network >> shift ||
      address === gateway ||
      (bits === 32 &&
        prefix < 31 &&
        [address, gateway].some(
          (value) => value === network || value === broadcast,
        ))
    )
      throw new Error("Invalid service network addresses");
  }
  return link;
}

export function readMacvlan(value: string | undefined) {
  if (!value) return;
  try {
    return parseMacvlan(JSON.parse(value));
  } catch {
    return;
  }
}

// Each service gets a separate link on the home network. Docker's automatic
// address allocation could collide with DHCP, so the holder uses fixed IPs.
export async function ensureMacvlan(
  docker: Pick<DockerClientLike, "getNetwork" | "createNetwork">,
  service: string,
  name: string,
  link: Macvlan,
) {
  link = parseMacvlan(link);
  const network = docker.getNetwork(name);
  const subnets = [link.ipv4, link.ipv6].map(({ subnet, gateway }) => ({
    Subnet: subnet,
    Gateway: gateway,
  }));
  const create = async () => {
    await docker.createNetwork({
      Name: name,
      CheckDuplicate: true,
      Driver: "macvlan",
      EnableIPv6: true,
      Options: { parent: link.parent, macvlan_mode: "bridge" },
      IPAM: { Config: subnets },
      Labels: { ...managedLabels("service-lan"), "sanctum.service": service },
    });
    return network.inspect();
  };
  type Network = Awaited<ReturnType<typeof network.inspect>>;
  const assertOwned = (found: Network) => {
    assertManaged({ name, labels: found.Labels }, "service-lan");
    if (
      found.Labels?.["sanctum.service"] !== service ||
      found.Driver !== "macvlan" ||
      found.Options?.macvlan_mode !== "bridge"
    )
      throw new Error(`Wrong configuration for ${name}`);
  };
  const matches = (found: Network) => {
    const configured = found.IPAM?.Config ?? [];
    try {
      return (
        found.EnableIPv6 === true &&
        found.Options?.parent === link.parent &&
        configured.length === subnets.length &&
        subnets.every((expected) =>
          configured.some(
            (actual) =>
              actual.Subnet !== undefined &&
              actual.Gateway !== undefined &&
              normalizeSubnet(actual.Subnet) === expected.Subnet &&
              normalizeAddress(actual.Gateway) === expected.Gateway,
          ),
        )
      );
    } catch {
      return false;
    }
  };
  let found: Network;
  let created = false;
  try {
    found = await network.inspect();
  } catch (error) {
    if (!isNotFound(error)) throw error;
    found = await create();
    created = true;
  }
  assertOwned(found);
  if (!matches(found) && !created) {
    // Remove the inspected identity, never a same-name replacement. Docker
    // also refuses removal if an endpoint attaches after this inspection.
    if (!found.Id || !found.Containers || Object.keys(found.Containers).length)
      throw new Error(`Refusing to replace occupied or unknown ${name}`);
    await docker.getNetwork(found.Id).remove();
    found = await create();
    assertOwned(found);
  }
  if (!matches(found)) throw new Error(`Wrong configuration for ${name}`);
  return found;
}
