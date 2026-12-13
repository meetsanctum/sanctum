import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";

import {
  appContainerName,
  createAppContainers,
  nodeImage,
} from "../src/apps/containers.js";
import { managedLabels } from "../src/docker-resources.js";
import { createOperations } from "../src/operations.js";
import { matterImage, matterServer } from "../src/services/matter-server.js";
import { serviceDefinitions } from "../src/services/registry.js";
import { createServices } from "../src/services/services.js";
import { createServicesStateStore } from "../src/services/state.js";
import { FakeDocker } from "./fake-docker.js";

vi.mock("../src/durable.js", async (original) => ({
  ...(await original<typeof import("../src/durable.js")>()),
  syncFileSystem: async () => {},
}));

const setting = JSON.stringify({
  parent: "eth0",
  ipv4: {
    subnet: "192.168.2.0/24",
    gateway: "192.168.2.1",
    address: "192.168.2.42",
  },
  ipv6: { subnet: "fd42::/64", gateway: "fd42::1", address: "fd42::42" },
});
const name = "matter-server";
const service = "sanctum-matter-server";
const holder = "sanctum-service-matter-server-holder";
const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function setup(config = setting) {
  const definition = matterServer(config);
  definition.lan!.app = "sanctum.example";
  const previous = serviceDefinitions.splice(
    0,
    serviceDefinitions.length,
    definition,
  );
  cleanups.push(() => {
    serviceDefinitions.splice(0, serviceDefinitions.length, ...previous);
  });
  const dataDir = await mkdtemp(join(tmpdir(), "sanctum-controller-"));
  cleanups.push(() => rm(dataDir, { recursive: true, force: true }));
  const docker = new FakeDocker();
  docker.load(matterImage, { title: name, version: "1.6.1" });
  docker.load(nodeImage, { title: "node", version: "24" });
  docker.onRun = (options) =>
    options.Labels?.["sanctum.role"] !== "service-rules"
      ? null
      : {
          code: 0,
          output: JSON.stringify({
            nftables: ["input", "output", "forward"].map((hook) => ({
              chain: { hook, policy: "drop" },
            })),
          }),
        };
  const store = await createServicesStateStore(dataDir);
  const services = createServices({
    docker,
    store,
    dataDir,
    hostDevDir: dataDir,
    managerImage: async () => nodeImage,
    operations: createOperations(),
    log: vi.fn(),
  });
  await services.start();
  const lan = definition.lan!;
  const ask = () => services.need(name, lan.app, lan.scopes);
  return {
    services,
    docker,
    store,
    dataDir,
    lan,
    ask,
    volume: definition.dataVolumes![0]!,
  };
}

it("accepts only its owner with every scope and waits for a configured link", async () => {
  const { services, docker, lan, ask } = await setup("invalid");
  await expect(
    services.need(name, "sanctum.other", lan.scopes),
  ).rejects.toThrow();
  await expect(services.need(name, lan.app, ["udp", "ipv6"])).rejects.toThrow();
  expect(services.status(name).state).toBe("off");
  await ask();
  await services.reconcile();
  expect(services.status(name)).toMatchObject({
    state: "waiting",
    problem: expect.stringContaining("SANCTUM_MATTER_LAN"),
  });
  expect(await services.matterDiagnostics()).toEqual({
    service: "waiting",
    network: "unconfigured",
  });
  expect(docker.networks.size).toBe(0);
  expect(docker.containers.size).toBe(0);
});

it("refuses a network with the wrong link even if the labels match", async () => {
  const { services, docker, lan, ask } = await setup();
  docker.networks.set(lan.network, {
    ...managedLabels("service-lan"),
    "sanctum.service": name,
  });
  await ask();
  await services.reconcile();
  expect(services.status(name).state).toBe("failed");
  expect(docker.container(holder)).toBeUndefined();
  expect(docker.container(service)).toBeUndefined();
});

it("does not create a new controller when a previously used volume is missing", async () => {
  const { services, docker, store, ask, volume } = await setup();
  await store.update((draft) => {
    draft.images = { [name]: matterImage };
  });
  await ask();
  await services.reconcile();
  expect(services.status(name).state).toBe("failed");
  expect(docker.volumes.has(volume)).toBe(false);
  expect(docker.container(service)).toBeUndefined();
});

it("waits for socket health and rolls back a failed image with only the controller data", async () => {
  const { services, docker, store, lan, ask, volume } = await setup();
  const previous = "example:old";
  docker.load(previous, { title: name, version: "old" });
  docker.volumes.set(volume, managedLabels(name));
  docker.volumeData.set(volume, "original identity");
  await store.update((draft) => {
    draft.images = { [name]: previous };
  });
  await ask();
  await services.reconcile();
  const trial = docker.container(service)!;
  expect(trial.options.Image).toBe(matterImage);
  expect(trial.options.HostConfig?.Binds).toEqual([
    `${volume}:/data`,
    `${lan.socket!.volume}:/home/node`,
  ]);
  expect(
    docker.container(holder)?.options.NetworkingConfig?.EndpointsConfig[
      lan.network
    ]?.IPAMConfig,
  ).toEqual({ IPv4Address: "192.168.2.42", IPv6Address: "fd42::42" });
  expect(store.current().imageChanges?.[name]?.volumes).toEqual([
    { name: volume, target: "/data" },
  ]);
  docker.volumeData.set(volume, "changed identity");
  trial.health = "starting";
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 180000 });
  await services.reconcile();
  expect(services.status(name).state).toBe("starting");
  expect(store.current().imageChanges?.[name]?.status).toBe("checking");
  trial.health = "unhealthy";
  await services.reconcile();
  expect(store.current().imageChanges?.[name]?.status).toBe("kept-back");
  expect(docker.container(service)?.options.Image).toBe(previous);
  expect(docker.volumeData.get(volume)).toBe("original identity");
  docker.container(service)!.health = "healthy";
  await services.reconcile();
  expect(services.status(name).state).toBe("running");
});

it("mounts only the socket read-only for the registered app declaring every required scope", async () => {
  const { docker, dataDir, lan, volume } = await setup();
  const apps = createAppContainers({
    dataDir,
    docker,
    log: vi.fn(),
    ownFolder: async () => {},
    images: { ensure: async () => "example-data" },
  });
  const folder = "1.0.0";
  const permissions = [
    "services:" + name,
    ...lan.scopes.map((scope) => `lan:${scope}:${name}`),
  ].map((id) => ({ id, needed: true }));
  async function run(app: string, required: typeof permissions) {
    const path = join(dataDir, "packages", app, folder);
    await mkdir(path, { recursive: true });
    await writeFile(join(path, "package.json"), "{}");
    await writeFile(
      join(path, "sanctum-app.json"),
      JSON.stringify({ id: app, permissions: required }),
    );
    await apps.start({ app, folder, memoryMb: 128 }, { keep: true });
    const config = docker.container(appContainerName(app))!.options.HostConfig!;
    expect(config.NetworkMode).toBe("none");
    expect(config.Mounts).not.toContainEqual(
      expect.objectContaining({ Source: volume }),
    );
    return config.Mounts;
  }
  const mount = expect.objectContaining({
    Source: lan.socket!.volume,
    Target: lan.socket!.path,
    ReadOnly: true,
  });
  expect(await run("sanctum.other", permissions)).not.toContainEqual(mount);
  expect(await run(lan.app, permissions)).toContainEqual(mount);
  expect(await run(lan.app, permissions.slice(0, -1))).not.toContainEqual(
    mount,
  );
});

it("reports a controller failure independently of unavailable diagnostics and skips a restarted holder", async () => {
  const { services, docker, ask, store } = await setup();
  await ask();
  await services.reconcile();
  docker.container(service)!.health = "unhealthy";
  expect(await services.matterDiagnostics()).toEqual({
    service: "failed",
    network: "unavailable",
  });
  docker.container(service)!.health = "healthy";
  docker.container(holder)!.startedAt = new Date(0);
  expect(await services.matterDiagnostics()).toEqual({
    service: "running",
    network: "inactive",
  });
  await store.update((draft) => {
    draft.serviceLan![name] = ["udp", "ipv6"];
  });
  expect((await services.matterDiagnostics()).network).toBe("inactive");
});

it("shares a check and discards its reply when the grants change", async () => {
  const { services, docker, ask, store } = await setup();
  await ask();
  await services.reconcile();
  const output = new PassThrough();
  const start = vi.fn(async () => output);
  const exec = vi.fn(async () => ({ start }));
  const get = docker.getContainer.bind(docker);
  const id = docker.container(holder)!.id;
  vi.spyOn(docker, "getContainer").mockImplementation((key) =>
    key === id ? Object.assign(get(key), { exec }) : get(key),
  );
  const first = services.matterDiagnostics();
  const second = services.matterDiagnostics();
  await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(exec).toHaveBeenCalledOnce();
  await store.update((draft) => {
    draft.serviceLan![name] = ["udp", "ipv6"];
  });
  output.end(
    JSON.stringify({
      ipv6: "configured",
      multicast: { ipv4: "quiet", ipv6: "quiet" },
      thread: "unknown",
      routes: null,
    }),
  );
  expect((await first).network).toBe("inactive");
  expect((await second).network).toBe("inactive");
  await services.matterDiagnostics();
  expect(exec).toHaveBeenCalledOnce();
});

const diagnosticReport = {
  ipv6: "configured",
  multicast: { ipv4: "quiet", ipv6: "quiet" },
  thread: "unknown",
  routes: null,
};

it("keeps a valid diagnostic report when the runtime writes a warning", async () => {
  const { services, docker, ask } = await setup();
  await ask();
  await services.reconcile();
  const exec = vi.fn(async ({ Cmd }: { Cmd: string[] }) => ({
    start: async () => {
      expect(Cmd.slice(-6)).toEqual([
        "timeout",
        "5",
        "node",
        "matter-probe.ts",
        "fd42::42",
        "fd42::/64",
      ]);
      // Run the wrapper with a local probe, combining both streams as a TTY does.
      const [command, ...args] = Cmd.slice(0, -6).concat(
        process.execPath,
        "-e",
        `process.stderr.write("ExperimentalWarning: Type stripping\\n");
         process.stdout.write(${JSON.stringify(JSON.stringify(diagnosticReport))});`,
      );
      const result = spawnSync(command!, args, {
        encoding: "utf8",
        timeout: 5000,
      });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      return Readable.from([result.stdout, result.stderr]);
    },
  }));
  const get = docker.getContainer.bind(docker);
  const id = docker.container(holder)!.id;
  vi.spyOn(docker, "getContainer").mockImplementation((key) =>
    key === id ? Object.assign(get(key), { exec }) : get(key),
  );

  expect(await services.matterDiagnostics()).toEqual({
    service: "running",
    network: "checked",
    ...diagnosticReport,
  });
});

it.each([
  { target: holder, change: "restarts" },
  { target: holder, change: "is replaced" },
  { target: service, change: "restarts" },
  { target: service, change: "is replaced" },
])(
  "discards an active check when $target $change",
  async ({ target, change }) => {
    const { services, docker, ask } = await setup();
    await ask();
    await services.reconcile();
    const output = new PassThrough();
    const start = vi.fn(async () => output);
    const get = docker.getContainer.bind(docker);
    const id = docker.container(holder)!.id;
    vi.spyOn(docker, "getContainer").mockImplementation((key) =>
      key === id
        ? Object.assign(get(key), { exec: async () => ({ start }) })
        : get(key),
    );
    const pending = services.matterDiagnostics();
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());

    const container = docker.container(target)!;
    if (change === "restarts") {
      container.startedAt = new Date(container.startedAt!.getTime() + 1000);
    } else {
      await docker.getContainer(container.id).remove();
      const replacement = docker.run(container.options);
      replacement.startedAt = container.startedAt;
    }
    output.end(JSON.stringify(diagnosticReport));

    expect(await pending).toEqual({ service: "running", network: "inactive" });
  },
);

it.each([
  { response: "{", problem: "malformed JSON" },
  {
    response:
      "ExperimentalWarning: Type stripping\n" +
      JSON.stringify(diagnosticReport),
    problem: "a warning before the report on stdout",
  },
  {
    response: JSON.stringify({ ...diagnosticReport, ipv6: "invalid" }),
    problem: "an invalid report field",
  },
  {
    response: JSON.stringify(diagnosticReport).padEnd(1025, " "),
    problem: "output exceeding 1024 characters",
  },
])("recovers after rejecting $problem", async ({ response }) => {
  const { services, docker, ask } = await setup();
  await ask();
  await services.reconcile();
  const invalid = new PassThrough();
  const valid = new PassThrough();
  const start = vi
    .fn()
    .mockResolvedValueOnce(invalid)
    .mockResolvedValueOnce(valid);
  const get = docker.getContainer.bind(docker);
  const id = docker.container(holder)!.id;
  vi.spyOn(docker, "getContainer").mockImplementation((key) =>
    key === id
      ? Object.assign(get(key), { exec: async () => ({ start }) })
      : get(key),
  );
  const first = services.matterDiagnostics();
  await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
  invalid.write(response.slice(0, 512));
  invalid.end(response.slice(512));
  expect(await first).toEqual({ service: "running", network: "unavailable" });

  const second = services.matterDiagnostics();
  await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2));
  valid.end(JSON.stringify(diagnosticReport));
  expect(await second).toEqual({
    service: "running",
    network: "checked",
    ...diagnosticReport,
  });
});
