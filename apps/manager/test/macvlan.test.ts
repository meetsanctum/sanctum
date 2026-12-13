import { expect, it, vi } from "vitest";

import { managedLabels } from "../src/docker-resources.js";
import type { DockerClientLike } from "../src/docker.js";
import { ensureMacvlan, readMacvlan } from "../src/services/macvlan.js";
import { stackLabel } from "../src/stack.js";

const service = "example";
const name = "sanctum-example-lan";
const link = {
  parent: "eth0",
  ipv4: {
    subnet: "192.168.2.0/24",
    gateway: "192.168.2.1",
    address: "192.168.2.42",
  },
  ipv6: { subnet: "fd42::/64", gateway: "fd42::1", address: "fd42::42" },
};
type Network = Awaited<
  ReturnType<ReturnType<DockerClientLike["getNetwork"]>["inspect"]>
>;
const configuration = (): Network => ({
  Id: "original",
  Containers: {},
  Driver: "macvlan",
  EnableIPv6: true,
  Options: { parent: link.parent, macvlan_mode: "bridge" },
  IPAM: {
    Config: [link.ipv4, link.ipv6].map(({ subnet, gateway }) => ({
      Subnet: subnet,
      Gateway: gateway,
    })),
  },
  Labels: { ...managedLabels("service-lan"), "sanctum.service": service },
});

function setup(initial?: Network) {
  let current = initial;
  let sequence = 0;
  const identities = new Map(initial?.Id ? [[initial.Id, initial]] : []);
  const remove = vi.fn(async (id: string) => {
    const found = identities.get(id);
    if (!found) throw { statusCode: 404 };
    if (Object.keys(found.Containers ?? {}).length) throw { statusCode: 403 };
    identities.delete(id);
    if (current === found) current = undefined;
  });
  const docker = {
    createNetwork: vi.fn(
      async (options: Parameters<DockerClientLike["createNetwork"]>[0]) => {
        if (current) throw { statusCode: 409 };
        const created = {
          ...options,
          Id: `created-${++sequence}`,
          Containers: {},
        };
        current = created;
        identities.set(created.Id, created);
      },
    ),
    getNetwork: (id: string) => ({
      inspect: async () => {
        const found = id === name ? current : identities.get(id);
        if (!found) throw { statusCode: 404 };
        return structuredClone(found);
      },
      remove: () => remove(id),
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
  } satisfies Pick<DockerClientLike, "getNetwork" | "createNetwork">;
  return {
    docker,
    remove,
    replace: (replacement: Network) => {
      current = replacement;
      identities.set(replacement.Id!, replacement);
    },
  };
}

it("creates and reuses the configured network", async () => {
  const { docker, remove } = setup();
  await ensureMacvlan(docker, service, name, link);
  await ensureMacvlan(docker, service, name, link);
  expect(docker.createNetwork).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ CheckDuplicate: true }),
  );
  expect(remove).not.toHaveBeenCalled();
});

it.each(["parent", "subnet", "gateway"])(
  "replaces an unused managed network after changing the %s",
  async (setting) => {
    const old = configuration();
    if (setting === "parent") old.Options!.parent = "eth1";
    if (setting === "subnet") old.IPAM!.Config![0]!.Subnet = "192.168.0.0/16";
    if (setting === "gateway") old.IPAM!.Config![1]!.Gateway = "fd42::2";
    const { docker, remove } = setup(old);
    const found = await ensureMacvlan(docker, service, name, link);
    expect(remove).toHaveBeenCalledExactlyOnceWith("original");
    expect(found.Options?.parent).toBe(link.parent);
    expect(found.IPAM?.Config).toEqual(configuration().IPAM!.Config);
    expect(found.Id).toBe("created-1");
  },
);

it.each([
  [
    "management label",
    (n: Network) => {
      delete n.Labels!["sanctum.managed"];
    },
  ],
  [
    "stack",
    (n: Network) => {
      n.Labels![stackLabel] = "another-stack";
    },
  ],
  [
    "role",
    (n: Network) => {
      n.Labels!["sanctum.role"] = "service-holder";
    },
  ],
  [
    "service",
    (n: Network) => {
      n.Labels!["sanctum.service"] = "other";
    },
  ],
  [
    "driver",
    (n: Network) => {
      n.Driver = "bridge";
    },
  ],
  [
    "mode",
    (n: Network) => {
      n.Options!.macvlan_mode = "private";
    },
  ],
  [
    "identity",
    (n: Network) => {
      delete n.Id;
    },
  ],
  [
    "endpoints",
    (n: Network) => {
      delete n.Containers;
    },
  ],
  [
    "occupied network",
    (n: Network) => {
      n.Containers = { peer: {} };
    },
  ],
] as const)("refuses a network with an unexpected %s", async (_, change) => {
  const old = configuration();
  old.Options!.parent = "eth1";
  change(old);
  const { docker, remove } = setup(old);
  await expect(ensureMacvlan(docker, service, name, link)).rejects.toThrow();
  expect(remove).not.toHaveBeenCalled();
  expect(docker.createNetwork).not.toHaveBeenCalled();
});

it("does not remove a same-name replacement", async () => {
  const old = configuration();
  old.Options!.parent = "eth1";
  const { docker, remove, replace } = setup(old);
  const removeOriginal = remove.getMockImplementation()!;
  remove.mockImplementation(async (id) => {
    replace({ ...configuration(), Id: "replacement", Labels: {} });
    return removeOriginal(id);
  });
  await expect(ensureMacvlan(docker, service, name, link)).rejects.toEqual({
    statusCode: 409,
  });
  expect(remove).toHaveBeenCalledExactlyOnceWith("original");
  expect((await docker.getNetwork(name).inspect()).Id).toBe("replacement");
});

it("leaves a network intact if an endpoint attaches before removal", async () => {
  const old = configuration();
  old.Options!.parent = "eth1";
  const { docker, remove } = setup(old);
  const removeOriginal = remove.getMockImplementation()!;
  remove.mockImplementation(async (id) => {
    old.Containers = { peer: {} };
    return removeOriginal(id);
  });
  await expect(ensureMacvlan(docker, service, name, link)).rejects.toEqual({
    statusCode: 403,
  });
  expect(docker.createNetwork).not.toHaveBeenCalled();
  expect((await docker.getNetwork(name).inspect()).Id).toBe("original");
});

it("validates the replacement before returning it", async () => {
  const old = configuration();
  old.Options!.parent = "eth1";
  const { docker, replace, remove } = setup(old);
  const create = docker.createNetwork.getMockImplementation()!;
  docker.createNetwork.mockImplementation(async (options) => {
    await create(options);
    replace({ ...configuration(), Id: "unexpected", Driver: "bridge" });
  });
  await expect(ensureMacvlan(docker, service, name, link)).rejects.toThrow(
    "Wrong configuration",
  );
  expect(remove).toHaveBeenCalledTimes(1);
});

it.each([
  ["ipv4", "subnet", "192.168.2.1/24"],
  ["ipv6", "subnet", "fd42::1/64"],
  ["ipv4", "address", "192.168.3.42"],
  ["ipv4", "gateway", "192.168.3.1"],
  ["ipv4", "address", "192.168.2.0"],
  ["ipv4", "gateway", "192.168.2.0"],
  ["ipv4", "address", "192.168.2.255"],
  ["ipv4", "gateway", "192.168.2.255"],
  ["ipv6", "address", "fd43::42"],
  ["ipv6", "gateway", "fd43::1"],
  ["ipv4", "address", "192.168.2.1"],
  ["ipv6", "address", "fd42:0:0:0:0:0:0:1"],
  ["ipv4", "subnet", "0.0.0.0/0"],
  ["ipv6", "subnet", "::/0"],
  ["ipv4", "subnet", "192.168.0.0/15"],
  ["ipv6", "subnet", "fc00::/6"],
] as const)(
  "rejects invalid %s %s %s before Docker changes",
  async (family, key, value) => {
    const invalid = structuredClone(link);
    invalid[family][key] = value;
    expect(readMacvlan(JSON.stringify(invalid))).toBeUndefined();
    const { docker } = setup();
    await expect(
      ensureMacvlan(docker, service, name, invalid),
    ).rejects.toThrow();
    expect(docker.createNetwork).not.toHaveBeenCalled();
  },
);

it("normalizes equivalent IPv6 addresses and subnets", async () => {
  const expanded = structuredClone(link);
  expanded.ipv6 = {
    subnet: "FD42:0000:0:0:0:0:0:0/64",
    gateway: "fd42:0:0:0:0:0:0:1",
    address: "fd42:0:0:0:0:0:0:0042",
  };
  expect(readMacvlan(JSON.stringify(expanded))).toEqual(link);
  const old = configuration();
  old.IPAM!.Config![1] = {
    Subnet: expanded.ipv6.subnet,
    Gateway: expanded.ipv6.gateway,
  };
  const { docker, remove } = setup(old);
  await ensureMacvlan(docker, service, name, expanded);
  expect(remove).not.toHaveBeenCalled();
  expect(docker.createNetwork).not.toHaveBeenCalled();
  const fresh = setup();
  const created = await ensureMacvlan(fresh.docker, service, name, expanded);
  expect(created.IPAM?.Config).toEqual(configuration().IPAM!.Config);
});

it("validates boundaries that fall within an address segment", () => {
  const partial = structuredClone(link);
  partial.ipv4 = {
    subnet: "172.16.2.128/25",
    gateway: "172.16.2.129",
    address: "172.16.2.170",
  };
  partial.ipv6 = {
    subnet: "fd42:abcd:1234:5678:9080::/73",
    gateway: "fd42:abcd:1234:5678:9080::1",
    address: "fd42:abcd:1234:5678:90ab:cdef:1234:5678",
  };
  expect(readMacvlan(JSON.stringify(partial))).toEqual(partial);
  partial.ipv4.subnet = "172.16.2.192/25";
  expect(readMacvlan(JSON.stringify(partial))).toBeUndefined();
  partial.ipv4.subnet = "172.16.2.128/25";
  partial.ipv6.subnet = "fd42:abcd:1234:5678:90c0::/73";
  expect(readMacvlan(JSON.stringify(partial))).toBeUndefined();
});
