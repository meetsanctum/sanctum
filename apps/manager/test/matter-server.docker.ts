import { execFile as exec } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it, vi } from "vitest";

import { realStack } from "./real-stack.js";
import { createDockerClient } from "../src/docker.js";

const run = promisify(exec);
const cli = async (...args: string[]) =>
  (await run("docker", args)).stdout.trim();

// An isolated bridge stands in for the wired interface. No household network,
// host socket, device or existing controller is used.
it("exchanges LAN traffic, keeps the controller identity and closes a live private WebSocket on revocation", async () => {
  const tag = randomBytes(4).toString("hex");
  vi.stubEnv("SANCTUM_STACK", "test-matter-" + tag);
  const parent = "test" + tag;
  const subnet = "fd42:1" + tag.slice(0, 3) + ":1" + tag.slice(3, 6) + "::";
  vi.stubEnv(
    "SANCTUM_MATTER_LAN",
    JSON.stringify({
      parent,
      ipv4: {
        subnet: "192.168.219.0/24",
        gateway: "192.168.219.1",
        address: "192.168.219.22",
      },
      ipv6: {
        subnet: subnet + "/64",
        gateway: subnet + "1",
        address: subnet + "22",
      },
    }),
  );
  const { stacked } = await import("../src/stack.js");
  const { createOperations } = await import("../src/operations.js");
  const { createServices } = await import("../src/services/services.js");
  const { createServicesStateStore } = await import("../src/services/state.js");
  const { serviceDefinitions, findService } =
    await import("../src/services/registry.js");
  const { matterImage } = await import("../src/services/matter-server.js");
  const name = "matter-server";
  const definition = findService(name)!;
  const lan = definition.lan!;
  const socket = lan.socket!;
  const previous = serviceDefinitions.splice(
    0,
    serviceDefinitions.length,
    definition,
  );
  const service = stacked("sanctum-matter-server");
  const holder = stacked("sanctum-service-matter-server-holder");
  const client = service + "-client";
  const carrier = service + "-carrier";
  const peer = service + "-peer";
  const other = service + "-other";
  const remote = "fd55:" + tag.slice(0, 4) + ":" + tag.slice(4) + "::";
  const probe = service + "-probe";
  const helper = service + ":test";
  const docker = createDockerClient();
  const dataDir = await mkdtemp(join(tmpdir(), "sanctum-matter-"));
  try {
    await cli(
      "network",
      "create",
      "--internal",
      "-o",
      "com.docker.network.bridge.name=" + parent,
      parent,
    );
    await realStack("test-matter").build("apps/manager/Dockerfile", helper);
    // A bridge without a live port has no carrier.
    await cli(
      "run",
      "--detach",
      "--network",
      parent,
      "--name",
      carrier,
      helper,
      "sleep",
      "600",
    );
    const store = await createServicesStateStore(dataDir);
    let applied: Promise<void> | undefined;
    const services = createServices({
      docker,
      store,
      managerImage: async () => helper,
      dataDir,
      hostDevDir: dataDir,
      operations: createOperations(),
      log: () => {},
      onChange: (): Promise<void> => (applied = services.reconcile()),
    });
    await services.start();
    async function start() {
      const { connection } = await services.need(name, lan.app, lan.scopes);
      expect(connection).toEqual({
        unix: { path: socket.path + "/server.sock" },
      });
      await applied;
      expect(services.status(name)).toMatchObject({
        state: "starting",
        image: matterImage,
      });
      await expect
        .poll(async () => (await services.endpoint(name))?.state, {
          timeout: 60000,
          interval: 1000,
        })
        .toBe("running");
      await services.reconcile();
      const server = await docker.getContainer(service).inspect();
      expect(server.HostConfig.NetworkMode).toBe(
        "container:" + (await docker.getContainer(holder).inspect()).Id,
      );
      expect(server.State.Health?.Status).toBe("healthy");
      // Check listeners inside the namespace too. A blocked TCP listener
      // would still be a control endpoint.
      expect(
        await cli("exec", service, "cat", "/proc/net/tcp", "/proc/net/tcp6"),
      ).not.toMatch(/:15CC\s/);
      await cli(
        "run",
        "--detach",
        "--name",
        client,
        "--network",
        "none",
        "--read-only",
        "--mount",
        `type=volume,source=${socket.volume},target=${socket.path},readonly,volume-nocopy`,
        "--entrypoint",
        "node",
        matterImage,
        "-e",
        `
        const ws = new (require("ws"))("ws+unix://${socket.path}/server.sock:/ws");
        ws.once("message", m => console.log(String(JSON.parse(m).compressed_fabric_id)));
        ws.on("close", () => console.log("closed"));
      `,
      );
      await expect
        .poll(() => cli("logs", client), { timeout: 10000 })
        .toMatch(/^\d+$/);
      return cli("logs", client);
    }
    expect(await services.matterDiagnostics()).toEqual({
      service: "off",
      network: "inactive",
    });
    const identity = await start();
    expect(await services.matterDiagnostics()).toEqual({
      service: "running",
      network: "checked",
      ipv6: "configured",
      multicast: { ipv4: "quiet", ipv6: "quiet" },
      thread: "unknown",
      routes: null,
    });
    await cli(
      "run",
      "--detach",
      "--network",
      lan.network,
      "--ip",
      "192.168.219.33",
      "--ip6",
      subnet + "33",
      "--name",
      peer,
      helper,
      "node",
      "-e",
      `
      const dgram = require("node:dgram");
      const dns = require("dns-packet");
      const instance = "plug._matter._tcp.local";
      const records = {
        type:"response", flags:dns.AUTHORITATIVE_ANSWER,
        answers:[
          {name:"_matter._tcp.local",type:"PTR",ttl:120,data:instance},
          {name:"_meshcop._udp.local",type:"PTR",ttl:120,data:"router._meshcop._udp.local"},
        ],
        additionals:[
          {name:instance,type:"SRV",ttl:120,data:{target:"device.local",port:5540}},
          {name:"device.local",type:"AAAA",ttl:120,data:"${subnet}33"},
          // A reflected record from a subnet beyond the controller's grant.
          {name:"device.local",type:"AAAA",ttl:120,data:"${remote}33"},
        ]
      };
      let answer = dns.encode(records);
      process.on("SIGUSR2", () => {
        records.answers.pop();
        answer = dns.encode(records);
        console.log("without Thread");
      });
      let ready = 0;
      for (const type of ["udp4", "udp6"]) {
        const udp = dgram.createSocket({ type, ipv6Only: type === "udp6" });
        udp.bind(45678, () => { if (++ready === 4) console.log("ready"); });
        udp.on("message", (message, remote) => {
          console.log(type + ":" + remote.address + ":" + message);
          udp.send("reply:" + message, remote.port, remote.address);
        });
        const group = type === "udp4" ? "224.0.0.251" : "ff02::fb";
        const iface = type === "udp4" ? "192.168.219.33" : "::%eth0";
        const target = type === "udp4" ? group : group + "%eth0";
        const mdns = dgram.createSocket({ type, reuseAddr: true, ipv6Only: type === "udp6" });
        mdns.bind(5353, () => {
          mdns.addMembership(group, iface);
          mdns.setMulticastInterface(iface);
          if (++ready === 4) console.log("ready");
        });
        mdns.on("message", message => {
          if (String(message) === "mdns-" + type + "-${tag}") {
            mdns.send("reply:" + message, 5353, target);
          } else if (message.length > 12 && message.includes("_meshcop") && !(message[2] & 128)) {
            mdns.send(answer,5353,target);
          }
        });
      }
      `,
    );
    await expect
      .poll(() => cli("logs", peer), { timeout: 6000 })
      .toContain("ready");
    // This peer also advertises its address on a second, isolated subnet.
    await cli(
      "network",
      "create",
      "--internal",
      "--ipv6",
      "--subnet",
      remote + "/64",
      other,
    );
    await cli("network", "connect", "--ip6", remote + "33", other, peer);
    // The probe shares the controller's filtered namespace. Every reply
    // must cross the macvlan link; the private socket cannot satisfy it.
    expect(
      await cli(
        "run",
        "--rm",
        "--name",
        probe,
        "--network",
        "container:" + holder,
        helper,
        "node",
        "-e",
        `
        const dgram = require("node:dgram");
        const pending = new Set(["udp4", "udp6", "mdns-udp4", "mdns-udp6"]);
        setTimeout(() => {
          console.error("Missing replies: " + [...pending]);
          process.exit(1);
        }, 8000);
        function received(key, message) {
          if (String(message) !== "reply:" + key + "-${tag}") return;
          pending.delete(key);
          if (!pending.size) {
            console.log("IPv4, IPv6 and mDNS replies received");
            process.exit(0);
          }
        }
        for (const type of ["udp4", "udp6"]) {
          const address = type === "udp4" ? "192.168.219.33" : "${subnet}33";
          const local = type === "udp4" ? "192.168.219.22" : "${subnet}22";
          const udp = dgram.createSocket({ type, ipv6Only: type === "udp6" });
          udp.on("message", (message, remote) => {
            if (remote.address === address) received(type, message);
          });
          udp.bind(0, local, () => {
            const send = () => udp.send(type + "-${tag}", 45678, address);
            send();
            setInterval(send, 200);
          });
          const group = type === "udp4" ? "224.0.0.251" : "ff02::fb";
          const iface = type === "udp4" ? local : "::%eth0";
          const target = type === "udp4" ? group : group + "%eth0";
          const mdns = dgram.createSocket({ type, reuseAddr: true, ipv6Only: type === "udp6" });
          mdns.on("message", message => received("mdns-" + type, message));
          mdns.bind(5353, () => {
            mdns.addMembership(group, iface);
            mdns.setMulticastInterface(iface);
            const send = () => mdns.send("mdns-" + type + "-${tag}", 5353, target);
            send();
            setInterval(send, 200);
          });
        }
        `,
      ),
    ).toBe("IPv4, IPv6 and mDNS replies received");
    const traffic = await cli("logs", peer);
    expect(traffic).toContain("udp4:192.168.219.22:udp4-" + tag);
    expect(traffic).toContain("udp6:" + subnet + "22:udp6-" + tag);
    expect(await services.matterDiagnostics()).toEqual({
      service: "running",
      network: "checked",
      ipv6: "configured",
      multicast: { ipv4: "observed", ipv6: "observed" },
      thread: "seen",
      routes: { selected: 1, outsideNetwork: 1, unreachable: 0 },
    });
    const adjust = (...args: string[]) =>
      cli(
        "run",
        "--rm",
        "--network",
        "container:" + holder,
        "--cap-add",
        "NET_ADMIN",
        helper,
        ...args,
      );
    await cli("kill", "--signal", "USR2", peer);
    await expect.poll(() => cli("logs", peer)).toContain("without Thread");
    await adjust("ip", "-6", "route", "add", "unreachable", subnet + "33/128");
    expect(await services.matterDiagnostics()).toMatchObject({
      ipv6: "configured",
      thread: "not-seen",
      routes: { selected: 0, outsideNetwork: 1, unreachable: 1 },
    });
    await adjust(
      "nft",
      "insert",
      "rule",
      "inet",
      "sanctum",
      "output",
      "udp",
      "dport",
      "5353",
      "drop",
    );
    expect(await services.matterDiagnostics()).toMatchObject({
      service: "running",
      network: "checked",
      ipv6: "configured",
      multicast: { ipv4: "blocked", ipv6: "blocked" },
      thread: "unknown",
      routes: null,
    });
    await adjust("ip", "-6", "addr", "del", subnet + "22/64", "dev", "eth0");
    expect(await services.matterDiagnostics()).toMatchObject({
      ipv6: "missing",
      routes: null,
    });
    await services.release(name, lan.app);
    expect(await services.matterDiagnostics()).toEqual({
      service: "off",
      network: "inactive",
    });
    await expect.poll(() => cli("logs", client)).toBe(identity + "\nclosed");
    expect(services.status(name).state).toBe("off");
    await expect(cli("inspect", service)).rejects.toThrow();
    await expect(cli("inspect", holder)).rejects.toThrow();
    await cli("rm", "-f", "-v", client);
    expect(await start()).toBe(identity);
  } finally {
    serviceDefinitions.splice(0, serviceDefinitions.length, ...previous);
    vi.unstubAllEnvs();
    for (const container of [client, service, holder, probe, peer, carrier])
      await cli("rm", "-f", "-v", container).catch(() => {});
    for (const volume of [socket.volume, ...definition.dataVolumes!])
      await cli("volume", "rm", volume).catch(() => {});
    for (const network of [lan.network, other, parent])
      await cli("network", "rm", network).catch(() => {});
    await cli("image", "rm", helper).catch(() => {});
    await rm(dataDir, { recursive: true, force: true });
  }
}, 300000);
