import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

const { transport } = vi.hoisted(() => ({
  transport: { current: undefined as unknown },
}));

// Keep bonjour-service's real parser and cache, replacing only its UDP socket.
vi.mock("bonjour-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("bonjour-service")>();
  return {
    ...actual,
    Bonjour: class {
      find(options: { type: string; protocol: "tcp" | "udp" }) {
        return new actual.Browser(transport.current, options);
      }
      destroy() {}
    },
  };
});

import { createDiscovery, type Discovery } from "../src/discovery.js";

const service = "_example._tcp";
const instance = `kitchen.${service}.local`;
const networks = {
  home: [{ address: "192.168.1.10", netmask: "255.255.255.0" }],
  own: ["192.168.1.10"],
  virtual: [],
};

function response(address?: string) {
  return {
    answers: [
      { name: `${service}.local`, type: "PTR", ttl: 4_500, data: instance },
    ],
    additionals: [
      {
        name: instance,
        type: "SRV",
        ttl: 120,
        data: { target: "kitchen.local", port: 8080 },
      },
      {
        name: instance,
        type: "TXT",
        ttl: 4_500,
        data: [Buffer.from("id=kitchen")],
      },
      ...(address
        ? [{ name: "kitchen.local", type: "A", ttl: 120, data: address }]
        : []),
    ],
  };
}

describe("browsing with bonjour-service", () => {
  let discovery: Discovery | undefined;
  afterEach(() => {
    discovery?.close();
    vi.useRealTimers();
  });

  function setUp() {
    vi.useFakeTimers();
    const mdns = Object.assign(new EventEmitter(), { query: vi.fn() });
    transport.current = mdns;
    discovery = createDiscovery({ networks: () => networks, waitMs: 0 });
    return mdns;
  }

  it("refreshes addresses even when a device's SRV and TXT stay the same", async () => {
    const mdns = setUp();
    const first = await discovery!.poll(null, [service]);
    mdns.emit("response", response("192.168.1.40"), {});
    await vi.advanceTimersByTimeAsync(250);
    const found = await discovery!.poll(first.after, [service]);
    expect(found.found[0]?.addresses).toEqual(["192.168.1.40"]);

    await vi.advanceTimersByTimeAsync(60_000);
    mdns.emit("response", response("192.168.1.41"), {});
    await vi.advanceTimersByTimeAsync(250);
    const moved = await discovery!.poll(found.after, [service]);
    expect(moved.found[0]?.addresses).toEqual(["192.168.1.41"]);
    expect(mdns.listenerCount("response")).toBe(1);
  });

  it("asks three times each minute, finding a device that answers only the last", async () => {
    const mdns = setUp();
    const first = await discovery!.poll(null, [service]);
    const asked = () => mdns.query.mock.calls.length;
    expect(asked()).toBe(1);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(asked()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked()).toBe(2);
    await vi.advanceTimersByTimeAsync(3_999);
    expect(asked()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked()).toBe(3);
    expect(mdns.query).toHaveBeenLastCalledWith(`${service}.local`, "PTR");

    // The first two answers were lost on the way.
    mdns.emit("response", response("192.168.1.40"), {});
    await vi.advanceTimersByTimeAsync(250);
    expect(await discovery!.poll(first.after, [service])).toMatchObject({
      found: [{ name: "kitchen", addresses: ["192.168.1.40"] }],
    });

    await vi.advanceTimersByTimeAsync(60_000 - 6_250);
    expect(asked()).toBe(4);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(asked()).toBe(6);
  });

  it("finds a device when a retry reply supplies the missing address", async () => {
    const mdns = setUp();
    await discovery!.poll(null, [service]);
    mdns.emit("response", response(), {});
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await discovery!.poll(null, [service])).toMatchObject({ found: [] });

    mdns.emit("response", response("192.168.1.40"), {});
    await vi.advanceTimersByTimeAsync(250);
    expect(await discovery!.poll(null, [service])).toMatchObject({
      found: [{ name: "kitchen", addresses: ["192.168.1.40"] }],
    });
  });

  it("keeps a reply that arrives just before a retry", async () => {
    const mdns = setUp();
    await discovery!.poll(null, [service]);
    await vi.advanceTimersByTimeAsync(1_999);
    mdns.emit("response", response("192.168.1.40"), {});
    await vi.advanceTimersByTimeAsync(250);
    expect(await discovery!.poll(null, [service])).toMatchObject({
      found: [{ name: "kitchen", addresses: ["192.168.1.40"] }],
    });
  });

  it("gives each service a full round when their start times differ", async () => {
    const mdns = setUp();
    const started = Date.now();
    const other = "_other._udp";
    const asked: [string, number][] = [];
    mdns.query.mockImplementation((name: string) => {
      asked.push([name, Date.now() - started]);
    });

    await discovery!.poll(null, [service]);
    await vi.advanceTimersByTimeAsync(59_000);
    await discovery!.poll(null, [service, other]);
    await vi.advanceTimersByTimeAsync(66_000);

    expect(asked).toEqual([
      [`${service}.local`, 0],
      [`${service}.local`, 2_000],
      [`${service}.local`, 6_000],
      [`${other}.local`, 59_000],
      [`${service}.local`, 60_000],
      [`${other}.local`, 61_000],
      [`${service}.local`, 62_000],
      [`${other}.local`, 65_000],
      [`${service}.local`, 66_000],
      [`${other}.local`, 119_000],
      [`${service}.local`, 120_000],
      [`${other}.local`, 121_000],
      [`${service}.local`, 122_000],
      [`${other}.local`, 125_000],
    ]);
    expect(mdns.listenerCount("response")).toBe(2);
  });

  it("stops asking for a service no longer looked for", async () => {
    const mdns = setUp();
    await discovery!.poll(null, [service]);
    await discovery!.poll(null, []);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(mdns.query).toHaveBeenCalledTimes(1);
    expect(mdns.listenerCount("response")).toBe(0);
  });

  it("stops asking when discovery closes with retries pending", async () => {
    const mdns = setUp();
    await discovery!.poll(null, [service]);
    discovery!.close();
    discovery = undefined;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(mdns.query).toHaveBeenCalledTimes(1);
    expect(mdns.listenerCount("response")).toBe(0);
  });

  it("loses an unanswered sighting after ten minutes even with a longer DNS TTL", async () => {
    const mdns = setUp();
    const first = await discovery!.poll(null, [service]);
    mdns.emit("response", response("192.168.1.40"), {});
    await vi.advanceTimersByTimeAsync(250);
    const found = await discovery!.poll(first.after, [service]);

    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(await discovery!.poll(found.after, [service])).toMatchObject({
      found: [],
      lost: [{ service, name: "kitchen" }],
    });
  });

  it("keeps a device that answers each round past the original DNS TTL", async () => {
    const mdns = setUp();
    await discovery!.poll(null, [service]);
    for (let round = 0; round < 80; round += 1) {
      mdns.emit("response", response("192.168.1.40"), {});
      await vi.advanceTimersByTimeAsync(60_000);
    }
    expect(await discovery!.poll(null, [service])).toMatchObject({
      found: [{ name: "kitchen", addresses: ["192.168.1.40"] }],
      lost: [],
    });
    expect(mdns.listenerCount("response")).toBe(1);
  });
});
