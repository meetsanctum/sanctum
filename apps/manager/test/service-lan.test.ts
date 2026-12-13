import { describe, expect, it } from "vitest";
import { serviceContainerOptions } from "../src/services/containers.js";
import {
  matchesServiceLan,
  serviceRules,
  type ServiceLan,
} from "../src/services/lan.js";

const lan: ServiceLan = {
  app: "sanctum.example",
  network: "example-lan",
  scopes: ["udp", "ipv6", "multicast"],
  prefixes: ["192.168.2.0/24", "fd02::/64", "fe80::/10"],
};

describe("a service's private network", () => {
  it("requires the exact grants for its owner, including after a restart", () => {
    expect(matchesServiceLan(lan, lan.app, ["ipv6", "multicast", "udp"])).toBe(
      true,
    );
    expect(matchesServiceLan(lan, lan.app)).toBe(false);
    expect(matchesServiceLan(lan, lan.app, ["udp", "ipv6"])).toBe(false);
    expect(matchesServiceLan(lan, lan.app, ["udp", "udp", "udp"])).toBe(false);
    expect(matchesServiceLan(lan, "sanctum.other", lan.scopes)).toBe(false);
    expect(
      matchesServiceLan({ ...lan, scopes: ["udp"] }, lan.app, lan.scopes),
    ).toBe(false);
  });

  it("limits UDP to approved peers and mDNS to the discovery groups", () => {
    const rules = serviceRules(lan);
    expect(rules).toContain(
      'oifname "eth0" ip6 daddr fd02::/64 meta l4proto udp accept',
    );
    expect(rules).toContain("ip saddr 192.168.2.0/24 fib daddr type local");
    expect(rules).toContain("ip6 daddr ff02::fb udp dport 5353");
    expect(rules).toContain("ip daddr 224.0.0.251 udp dport 5353");
    expect(rules).not.toContain("ct state established");
    expect(rules.match(/policy drop/g)).toHaveLength(3);
    const plain = serviceRules({
      ...lan,
      scopes: ["udp"],
      prefixes: ["10.0.5.0/24"],
    });
    expect(plain).not.toMatch(/ip6|5353|igmp/);
    expect(serviceRules({ ...lan, prefixes: ["fd02::/64"] })).not.toMatch(
      /igmp|224\.0/,
    );
    expect(serviceRules({ ...lan, scopes: ["udp", "ipv6"] })).not.toMatch(
      /5353|igmp/,
    );
    expect(() => serviceRules({ ...lan, scopes: ["udp"] })).toThrow(/IPv6/);
  });

  it.each([false, true])(
    "allows IPv6 membership control with application multicast set to %s",
    (multicast) => {
      const rules = serviceRules({
        ...lan,
        scopes: multicast ? ["udp", "ipv6", "multicast"] : ["udp", "ipv6"],
      });
      const membership = rules
        .split("\n")
        .filter((rule) => /type 13[012]|type 143/.test(rule));
      expect(membership).toEqual([
        'iifname "eth0" ip6 saddr fe80::/10 ip6 daddr ff02::/16 ip6 hoplimit 1 icmpv6 type 130 accept',
        'oifname "eth0" ip6 saddr { ::/128, fe80::/10 } ip6 hoplimit 1 ip6 daddr ff02::/16 icmpv6 type 131 accept',
        'oifname "eth0" ip6 saddr { ::/128, fe80::/10 } ip6 hoplimit 1 ip6 daddr ff02::2 icmpv6 type 132 accept',
        'oifname "eth0" ip6 saddr { ::/128, fe80::/10 } ip6 hoplimit 1 ip6 daddr ff02::16 icmpv6 type 143 accept',
      ]);
      const multicastUdp = rules
        .split("\n")
        .filter((rule) => /(?:ff02::|224\.0\.)/.test(rule) && /udp/.test(rule));
      expect(multicastUdp.length).toBe(multicast ? 5 : 0);
      for (const rule of multicastUdp)
        expect(rule).toContain("udp dport 5353 accept");
      expect(rules.match(/policy drop/g)).toHaveLength(3);
    },
  );

  it.each([
    "::/0",
    "fd00::/1",
    "fe80::/9",
    "::1/128",
    "2001:db8::/64",
    "127.0.0.11/32",
    "10.0.0.0/7",
    "192.168.0.0/8",
    "8.8.8.8/32",
    "fd01::/64\naccept",
  ])("refuses %s", (prefix) => {
    expect(() =>
      serviceRules({ ...lan, prefixes: [...lan.prefixes, prefix] }),
    ).toThrow();
  });

  it("keeps the service unprivileged and off the core network", () => {
    const spec = serviceContainerOptions(
      "example",
      { image: "example" },
      "holder",
    );
    expect(spec.NetworkingConfig).toBeUndefined();
    expect(spec.HostConfig).toMatchObject({
      CapDrop: ["ALL"],
      NetworkMode: "container:holder",
      RestartPolicy: { Name: "no" },
      SecurityOpt: ["no-new-privileges"],
    });
    expect(spec.HostConfig).not.toHaveProperty("CapAdd");
  });
});
