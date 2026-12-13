import dns from "dns-packet";
import { expect, it } from "vitest";

import { observations, routes } from "../matter-probe.js";

const service = "_matterc._udp.local";
const instance = "socket." + service;
const address: dns.Answer = {
  name: "socket.local",
  type: "AAAA",
  ttl: 120,
  data: "fd55::1",
};
const pointer: dns.Answer = {
  name: service,
  type: "PTR",
  ttl: 120,
  data: instance,
};
const server: dns.Answer = {
  name: instance,
  type: "SRV",
  ttl: 120,
  data: { target: "Socket.Local", port: 5540 },
};
const thread: dns.Answer = {
  name: "_meshcop._udp.local",
  type: "PTR",
  ttl: 120,
  data: "router._meshcop._udp.local",
};
const response = (...answers: dns.Answer[]) =>
  dns.encode({ type: "response", answers });

it("matches only advertised Matter addresses across packets and separates an outside subnet", async () => {
  const seen = observations();
  expect(
    seen.receive(
      response(address, { ...address, name: "other.local", data: "fd42::3" }),
    ),
  ).toBe(false);
  seen.receive(response(server));
  expect(seen.peers().size).toBe(0);
  expect(seen.receive(response(pointer))).toBe(true);
  seen.receive(response(pointer, address));
  expect(seen.peers()).toEqual(new Set(["fd55::1"]));
  expect(await routes(seen.peers(), "fd42::/64")).toEqual({
    outsideNetwork: 1,
    selected: 0,
    unreachable: 0,
  });
  expect(seen.router()).toBe(false);
  expect(seen.receive(response(thread))).toBe(true);
  expect(seen.router()).toBe(true);
});

it("ignores malformed packets, queries, unrelated answers, and goodbye records", () => {
  const seen = observations();
  const bad = response(thread);
  bad.writeUInt16BE(65535, 6);
  for (const message of [
    Buffer.alloc(0),
    bad,
    response(thread).subarray(0, 15),
    dns.encode({ type: "query", answers: [thread] }),
    response({ ...thread, ttl: 0 }),
    response({ ...thread, data: "other.local" }),
    response({ ...thread, name: "_other._udp.local" }),
  ])
    expect(seen.receive(message)).toBe(false);
  expect(seen.router()).toBe(false);
  expect(seen.peers().size).toBe(0);
});
