import { createHash } from "node:crypto";
import { z } from "zod";

import { assertManaged, managedLabels } from "../docker-resources.js";
import { inspectContainer, type DockerClientLike } from "../docker.js";
import { networkRules } from "../network-rules.js";
import { ensureMacvlan, type Macvlan } from "./macvlan.js";
import { stacked } from "../stack.js";
import type { ServiceDefinition } from "./registry.js";
import type { ServicesState } from "./state.js";

// The registry chooses the network and peers. A caller can only confirm the
// exact scopes that service needs. No addresses or interfaces come from apps.
export const serviceScopes = z
  .array(z.enum(["udp", "ipv6", "multicast"]))
  .min(1)
  .max(3)
  .refine(
    (scopes) =>
      scopes.includes("udp") && new Set(scopes).size === scopes.length,
  );
export type ServiceScopes = z.infer<typeof serviceScopes>;

export type ServiceLan = {
  app: string;
  scopes: ServiceScopes;
  // A dedicated Docker network provisioned for this service.
  network: string;
  // Approved home subnets, including routed IPv6 prefixes.
  prefixes: string[];
  macvlan?: Macvlan;
  socket?: { volume: string; directory: string; path: string };
};

export function matchesServiceLan(
  lan: ServiceLan,
  app: string,
  scopes?: ServiceScopes,
) {
  return (
    app === lan.app &&
    serviceScopes.safeParse(scopes).success &&
    lan.scopes.length === scopes?.length &&
    scopes.every((s) => lan.scopes.includes(s))
  );
}

// Never fall back to an ordinary container when a saved grant or a
// service's network requirements have changed across manager versions.
export function validServiceNetwork(
  definition: ServiceDefinition,
  state: ServicesState,
) {
  const { name, lan } = definition;
  const saved = state.serviceLan?.[name];
  if (!lan) return saved === undefined;
  const apps = state.apps[name] ?? [];
  return (
    apps.length === 1 &&
    matchesServiceLan(lan, apps[0]!, saved) &&
    !definition.forCore &&
    !definition.url &&
    !definition.mqttTopics &&
    !definition.largeImage
  );
}

const role = "service-holder";
const holderName = (service: string) =>
  stacked(`sanctum-service-${service}-holder`);

// Only private home prefixes. Never interpolate text from a request into nft.
// Unicast UDP includes reports sent long after an initial exchange. Multicast
// DNS is limited to its two link-local groups, independent of unicast access.
function family(prefix: string) {
  const [address, size] = prefix.split("/");
  if (z.cidrv4().safeParse(prefix).success) {
    const [a, b] = address!.split(".").map(Number);
    if (
      (a === 10 && Number(size) >= 8) ||
      (a === 172 && b! >= 16 && b! <= 31 && Number(size) >= 12) ||
      (a === 192 && b === 168 && Number(size) >= 16)
    )
      return "ip";
  }
  if (
    z.cidrv6().safeParse(prefix).success &&
    !prefix.includes("%") &&
    ((/^f[cd][0-9a-f]{2}:/i.test(prefix) && Number(size) >= 7) ||
      (/^fe[89ab][0-9a-f]:/i.test(prefix) && Number(size) >= 10))
  )
    return "ip6";
  throw new Error(`Invalid local service prefix ${prefix}`);
}

export function serviceRules(lan: ServiceLan) {
  const scopes = serviceScopes.parse(lan.scopes);
  const multicast = scopes.includes("multicast");
  const ipv6 = scopes.includes("ipv6");
  const incoming: string[] = [];
  const outgoing: string[] = [];
  const prefixes = lan.prefixes.map((prefix) => ({
    prefix,
    ip: family(prefix),
  }));
  if (!prefixes.length || ipv6 !== prefixes.some((p) => p.ip === "ip6"))
    throw new Error("Service prefixes disagree with IPv6 grant");
  for (const ip of ["ip", "ip6"]) {
    const peers = prefixes.filter((p) => p.ip === ip).map((p) => p.prefix);
    if (!peers.length) continue;
    const group = ip === "ip" ? "224.0.0.251" : "ff02::fb";
    if (multicast) outgoing.push(`${ip} daddr ${group} udp dport 5353 accept`);
    for (const peer of peers) {
      outgoing.push(`${ip} daddr ${peer} meta l4proto udp accept`);
      incoming.push(
        `${ip} saddr ${peer} fib daddr type local meta l4proto udp accept`,
      );
      if (multicast)
        incoming.push(
          `${ip} saddr ${peer} ${ip} daddr ${group} udp dport 5353 accept`,
        );
    }
  }
  if (ipv6) {
    // The kernel needs neighbour discovery even without application multicast.
    const neighbor =
      "ip6 hoplimit 255 icmpv6 type { nd-neighbor-solicit, nd-neighbor-advert } accept";
    incoming.push(
      neighbor,
      "ip6 saddr fe80::/10 ip6 hoplimit 255 icmpv6 type nd-router-advert accept",
    );
    outgoing.push(
      neighbor,
      "ip6 hoplimit 255 icmpv6 type nd-router-solicit accept",
    );
    // Solicited-node membership keeps unicast IPv6 reachable. This permits
    // link control only; application multicast still needs its own grant.
    incoming.push(
      "ip6 saddr fe80::/10 ip6 daddr ff02::/16 ip6 hoplimit 1 icmpv6 type 130 accept",
    );
    outgoing.push(
      ...[
        "ip6 daddr ff02::/16 icmpv6 type 131",
        "ip6 daddr ff02::2 icmpv6 type 132",
        "ip6 daddr ff02::16 icmpv6 type 143",
      ].map(
        (rule) =>
          `ip6 saddr { ::/128, fe80::/10 } ip6 hoplimit 1 ${rule} accept`,
      ),
    );
  }
  if (multicast && prefixes.some((p) => p.ip === "ip")) {
    incoming.push("ip protocol igmp accept");
    outgoing.push("ip protocol igmp accept");
  }
  const chain = (hook: string, device: string, rules: string[]) => [
    `chain ${hook} {`,
    `type filter hook ${hook} priority 0; policy drop;`,
    ...rules.map((rule) => `${device} "eth0" ${rule}`),
    "}",
  ];
  return [
    "table inet sanctum {",
    ...chain("input", "iifname", incoming),
    ...chain("output", "oifname", outgoing),
    "chain forward { type filter hook forward priority 0; policy drop; }",
    "}",
    "",
  ].join("\n");
}

export async function removeServiceHolder(
  docker: DockerClientLike,
  service: string,
) {
  const name = holderName(service);
  const holder = await inspectContainer(docker, name);
  if (!holder) return;
  assertManaged({ labels: holder.Config.Labels, name }, role);
  await docker.getContainer(holder.Id).remove({ force: true });
}

// Reuse only a holder this process successfully filtered, and only while
// its original network namespace is alive. A restart loses the rules.
export function createServiceNetworks(
  docker: DockerClientLike,
  image: () => Promise<string>,
) {
  const active = new Map<
    string,
    { id: string; started?: string; policy: string }
  >();
  async function ensure(
    service: string,
    lan: ServiceLan,
    stop: () => Promise<void>,
  ) {
    const name = holderName(service);
    const policy = policyOf(lan);
    const idInUse = await current(service, lan);
    if (idInUse) return idInUse;
    active.delete(service);
    await stop();
    await removeServiceHolder(docker, service);
    const rules = serviceRules(lan);
    const network = lan.macvlan
      ? await ensureMacvlan(docker, service, lan.network, lan.macvlan)
      : await docker.getNetwork(lan.network).inspect();
    assertManaged({ labels: network.Labels, name: lan.network }, "service-lan");
    if (network.Labels?.["sanctum.service"] !== service)
      throw new Error("Wrong service network");
    const { id } = await docker.createContainer({
      name,
      Image: await image(),
      Cmd: ["sleep", "2147483647"],
      User: "65534:65534",
      ...(lan.macvlan && {
        NetworkingConfig: {
          EndpointsConfig: {
            [lan.network]: {
              IPAMConfig: {
                IPv4Address: lan.macvlan.ipv4.address,
                IPv6Address: lan.macvlan.ipv6.address,
              },
            },
          },
        },
      }),
      Labels: { ...managedLabels(role), "sanctum.service": service },
      HostConfig: {
        NetworkMode: lan.network,
        ReadonlyRootfs: true,
        CapDrop: ["ALL"],
        SecurityOpt: ["no-new-privileges"],
        Init: true,
        RestartPolicy: { Name: "no" },
      },
    });
    try {
      await docker.getContainer(id).start();
      const result = await networkRules(
        docker,
        image,
        stacked(`sanctum-service-${service}-rules`),
        "service-rules",
        { "sanctum.service": service },
        id,
        `printf '%s\\n' "$SANCTUM_RULES" | nft -f - && nft -j list table inet sanctum`,
        rules,
      );
      if (result.code !== 0)
        throw new Error(
          `Service network rules failed: ${result.output.slice(0, 200)}`,
        );
      const chains = z
        .object({
          nftables: z.array(
            z.object({
              chain: z
                .object({ hook: z.string(), policy: z.string() })
                .optional(),
            }),
          ),
        })
        .parse(JSON.parse(result.output)).nftables;
      if (
        !["input", "output", "forward"].every((hook) =>
          chains.some(
            ({ chain }) => chain?.hook === hook && chain.policy === "drop",
          ),
        )
      )
        throw new Error("Unconfirmed service network policy");
      const current = await docker.getContainer(id).inspect();
      if (!current.State.Running) throw new Error("Service network stopped");
      active.set(service, { id, started: current.State.StartedAt, policy });
      return id;
    } catch (error) {
      await removeServiceHolder(docker, service);
      throw error;
    }
  }

  function policyOf(lan: ServiceLan) {
    return createHash("sha256").update(JSON.stringify(lan)).digest("hex");
  }

  async function current(service: string, lan: ServiceLan) {
    const policy = policyOf(lan);
    const known = active.get(service);
    const holder = await inspectContainer(docker, holderName(service));
    if (
      known?.policy === policy &&
      holder?.Id === known.id &&
      holder.State.Running &&
      !holder.State.Restarting &&
      holder.State.StartedAt === known.started &&
      holder.HostConfig.NetworkMode === lan.network
    )
      return known.id;
  }

  return { ensure, current };
}
