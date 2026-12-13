import { execFile as exec } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { createDockerClient } from "../src/docker.js";
import { managedLabels } from "../src/docker-resources.js";
import { createOperations } from "../src/operations.js";
import { serviceContainerName } from "../src/services/containers.js";
import {
  serviceDefinitions,
  type ServiceDefinition,
} from "../src/services/registry.js";
import { createServices } from "../src/services/services.js";
import { createServicesStateStore } from "../src/services/state.js";
import { stacked } from "../src/stack.js";

const run = promisify(exec);
const cli = async (...args: string[]) =>
  (await run("docker", args)).stdout.trim();
const tag = randomBytes(4).toString("hex");
const name = "example-" + tag;
const app = "sanctum.example";
const network = "sanctum-example-net-" + tag;
const peer = network + "-peer";
const other = network + "-other";
const service = serviceContainerName(name);
const image = network + ":test";
const base = /^FROM (\S+) AS runtime$/m.exec(
  readFileSync(new URL("../Dockerfile", import.meta.url), "utf8"),
)![1]!;
const subnet = "fd42:" + tag.slice(0, 4) + ":" + tag.slice(4) + "::";
const address = subnet + "22";

// An isolated segment with a device on it. The service gets a route to
// all three addresses, but only one is approved. A documentation-only
// IPv4 subnet stands in for an external destination without Internet access.
it("enforces local UDP and mDNS before startup and closes a live service on revoke", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "sanctum-service-lan-"));
  const docker = createDockerClient();
  const definition: ServiceDefinition = {
    name,
    forApps: true,
    needs: [],
    memoryMb: 64,
    dataNeedsNoCopy: true,
    lan: {
      app,
      network,
      scopes: ["udp", "ipv6", "multicast"],
      prefixes: [address + "/128", "fe80::/10"],
    },
    spec: () => ({
      image,
      cmd: [
        "node",
        "-e",
        `
      process.on("SIGTERM",()=>process.exit(0));
      const socket=require('node:dgram').createSocket('udp6');
      socket.bind(40000, '::', () => setInterval(()=>socket.send('tick',45678,'${address}'),150));
      socket.on('message',msg=>console.log(String(msg)));
      const mdns=require('node:dgram').createSocket('udp6');
      mdns.bind(5353,()=>{
        mdns.addMembership('ff02::fb','::%eth0');
        console.log('mDNS ready');
      });
      mdns.on('message',msg=>console.log(String(msg)));
    `,
      ],
    }),
  };
  const original = serviceDefinitions.splice(
    0,
    serviceDefinitions.length,
    definition,
  );
  try {
    await new Promise<void>((resolve, reject) => {
      const build = exec(
        "docker",
        ["build", "--quiet", "-t", image, "-"],
        (e) => (e ? reject(e) : resolve()),
      );
      build.stdin!.end(
        `FROM ${base}\nRUN apk add --no-cache nftables\nLABEL sanctum.test="${tag}"\n`,
      );
    });
    const labels = { ...managedLabels("service-lan"), "sanctum.service": name };
    await cli(
      "network",
      "create",
      "--internal",
      "--ipv6",
      "--subnet",
      subnet + "/64",
      "--subnet",
      "192.0.2.0/24",
      ...Object.entries(labels).flatMap(([key, value]) => [
        "--label",
        key + "=" + value,
      ]),
      network,
    );
    await cli(
      "run",
      "--detach",
      "--name",
      peer,
      "--network",
      network,
      "--ip6",
      address,
      image,
      "node",
      "-e",
      `
      const dgram=require('node:dgram');
      const udp=dgram.createSocket('udp6');
      udp.bind(45678);
      udp.on('message',(msg,remote)=>{
        console.log(String(msg));
        udp.send('reply',remote.port,remote.address);
      });
      const mdns=dgram.createSocket('udp6');
      mdns.bind(5353,()=>mdns.addMembership("ff02::fb","::%eth0"));
      mdns.on('message',msg=>console.log(String(msg)));
      require("node:net").createServer(c=>c.end()).listen(45678);
    `,
    );
    await cli(
      "run",
      "--detach",
      "--name",
      other,
      "--network",
      network,
      "--ip6",
      subnet + "33",
      "--ip",
      "192.0.2.33",
      image,
      "node",
      "-e",
      `
      const s=require("node:dgram").createSocket("udp6");
      s.bind(45678, "::", ()=>console.log("ready"));
      s.on("message",msg=>console.log(String(msg)));
    `,
    );
    await expect
      .poll(() => cli("logs", other), { timeout: 5000 })
      .toContain("ready");
    // Verify the receiving socket and route independently of the filter.
    await cli(
      "exec",
      peer,
      "node",
      "-e",
      `
      const udp=require("node:dgram").createSocket("udp4");
      udp.send("control",45678,"192.0.2.33",()=>udp.close());
    `,
    );
    await expect.poll(() => cli("logs", other)).toContain("control");
    const store = await createServicesStateStore(dataDir);
    const services = createServices({
      docker,
      store,
      managerImage: async () => image,
      dataDir,
      hostDevDir: dataDir,
      operations: createOperations(),
      log: () => {},
      onChange: () => services.reconcile(),
    });
    await services.start();
    await services.need(name, app, definition.lan!.scopes);
    await expect
      .poll(() => services.status(name), { timeout: 15000 })
      .toMatchObject({ state: "running" });
    await expect
      .poll(() => cli("logs", service), { timeout: 6000 })
      .toContain("reply");
    const mode = await cli(
      "inspect",
      "-f",
      "{{.HostConfig.NetworkMode}}",
      service,
    );
    expect(mode).toMatch(/^container:/);
    const serviceAddress = await cli(
      "inspect",
      "-f",
      `{{(index .NetworkSettings.Networks "${network}").GlobalIPv6Address}}`,
      mode.slice("container:".length),
    );
    for (const [source, message] of [
      [peer, "approved-incoming"],
      [other, "unapproved-incoming"],
    ] as const) {
      await cli(
        "exec",
        source,
        "node",
        "-e",
        `
      const udp=require('node:dgram').createSocket('udp6');
      udp.send('${message}',40000,'${serviceAddress}',()=>udp.close());
    `,
      );
    }
    await expect
      .poll(() => cli("logs", service), { timeout: 6000 })
      .toContain("approved-incoming");
    await expect
      .poll(() => cli("logs", service), { timeout: 6000 })
      .toContain("mDNS ready");
    await cli(
      "exec",
      peer,
      "node",
      "-e",
      `
      const udp=require('node:dgram').createSocket('udp6');
      udp.bind(0,'${address}',()=>udp.send('device-announcement',5353,'ff02::fb%eth0',()=>udp.close()));
    `,
    );
    await expect
      .poll(() => cli("logs", service), { timeout: 6000 })
      .toContain("device-announcement");
    const script = `
      const udp=require('node:dgram').createSocket('udp6');
      udp.bind(0,()=>{
        udp.send('discover',5353,'ff02::fb%eth0');
        udp.send('wrong-group-port',45678,'ff02::fb%eth0');
        udp.send('unapproved',45678,'${subnet}33',()=>udp.close());
      });
      const external=require("node:dgram").createSocket("udp4");
      external.send("external",45678,"192.0.2.33",()=>external.close());
      const tcp=require("node:net").connect(45678,"${address}",()=>process.exit(1));
      tcp.setTimeout(650,()=>tcp.destroy());
      tcp.on("error",()=>process.exit(1));
    `;
    await cli("exec", service, "node", "-e", script);
    await expect
      .poll(() => cli("logs", peer), { timeout: 6000 })
      .toContain("discover");
    expect(await cli("logs", service)).not.toContain("unapproved-incoming");
    expect(await cli("logs", peer)).not.toContain("wrong-group-port");
    expect(await cli("logs", other)).toBe("ready\ncontrol");
    await services.release(name, app);
    await expect(cli("container", "inspect", service)).rejects.toThrow();
    await expect(
      cli("container", "inspect", mode.slice("container:".length)),
    ).rejects.toThrow();
    const before = await cli("logs", peer);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await cli("logs", peer)).toBe(before);
    await services.reconcile();
    expect(services.status(name).state).toBe("off");

    // Without multicast the same unicast exchange still works. A later
    // registry expansion cannot silently reuse those stored grants.
    definition.lan!.scopes = ["udp", "ipv6"];
    await services.need(name, app, definition.lan!.scopes);
    await expect
      .poll(() => services.status(name), { timeout: 15000 })
      .toMatchObject({ state: "running" });
    await expect
      .poll(() => cli("logs", service), { timeout: 6000 })
      .toContain("reply");
    await cli(
      "exec",
      service,
      "node",
      "-e",
      script.replace("discover", "denied"),
    );
    expect(await cli("logs", peer)).not.toContain("denied");
    definition.lan!.scopes = ["udp", "ipv6", "multicast"];
    await services.reconcile();
    expect(services.status(name).state).toBe("failed");
    await expect(cli("container", "inspect", service)).rejects.toThrow();
  } finally {
    serviceDefinitions.splice(0, serviceDefinitions.length, ...original);
    for (const container of [
      service,
      stacked("sanctum-service-" + name + "-holder"),
      peer,
      other,
    ])
      await cli("rm", "-f", container).catch(() => {});
    await cli("network", "rm", network).catch(() => {});
    await cli("image", "rm", image).catch(() => {});
    await rm(dataDir, { recursive: true, force: true });
  }
}, 300000);
