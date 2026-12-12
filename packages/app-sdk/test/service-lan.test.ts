import { describe, expect, it } from "vitest";
import {
  defineApp,
  lanRanges,
  permissionWords,
  serviceLanPermission,
} from "../src/index.js";

const service = "services:example";
const udp = serviceLanPermission("example", "udp");
const ipv6 = serviceLanPermission("example", "ipv6");
const multicast = serviceLanPermission("example", "multicast");
const build = (ids: string[], optional?: string) =>
  defineApp({
    id: "sanctum.example",
    name: "Example",
    version: "1.0.0",
    core: "^2.0.0",
    permissions: ids.map((id) => ({
      id,
      reason: "Find devices.",
      needed: id !== optional,
    })),
    actions: [],
    events: [],
  });

describe("a service's local network", () => {
  it("keeps grants out of app TCP access and names each service in both languages", () => {
    const ids = [service, udp, ipv6, multicast];
    expect(() => build(ids)).not.toThrow();
    expect(lanRanges(ids)).toEqual([]);
    for (const language of ["de", "en"] as const) {
      const titles = [udp, ipv6, multicast].map(
        (id) => permissionWords(language, id).title,
      );
      expect(new Set(titles).size).toBe(3);
      for (const title of titles) {
        expect(title).toContain("example");
        expect(title).not.toMatch(/^lan:/);
      }
    }
  });
  it.each(
    [
      [udp],
      [service, ipv6],
      [service, udp, "lan:multicast:other"],
      [service, udp, "lan:ipv6"],
      [service, udp, "lan:udp:example:other"],
      [service, udp, "lan:udp:123"],
      [service, udp, "lan:multicast:*"],
    ].map((ids) => ({ ids })),
  )("rejects malformed or incomplete requests $ids", ({ ids }) => {
    expect(() => build(ids)).toThrow();
  });
  it("requires the entire service grant", () => {
    for (const id of [service, udp, multicast])
      expect(() => build([service, udp, multicast], id)).toThrow();
  });
});
