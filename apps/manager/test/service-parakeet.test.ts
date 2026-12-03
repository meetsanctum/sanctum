import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createCapacity, type HeldApp } from "../src/apps/capacity.js";
import { sanctumNetworkName } from "../src/core-container.js";
import { createOperations } from "../src/operations.js";
import {
  parakeetData,
  parakeetImage,
  parakeetSetupProbe,
  parakeetSpec,
  parakeetUrl,
} from "../src/services/parakeet.js";
import { findService } from "../src/services/registry.js";
import { createServer } from "../src/server.js";
import { serviceChange } from "../src/audit.js";
import { createServices, noMemoryProblem } from "../src/services/services.js";
import { createServicesStateStore } from "../src/services/state.js";
import type { UpdateService } from "../src/update/service.js";
import { FakeDocker } from "./fake-docker.js";
import { hostDev } from "./host-dev.js";

// Parakeet, which the core wants for itself to hear open speech: no app asks
// for it, and the core reaches it on a dedicated Unix socket.

const name = "parakeet";
const containerName = "sanctum-parakeet";
const totalMemory = () => 4096 * 1024 * 1024;

const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function setupHost({
  held = [],
  beforeAdmission,
}: { held?: HeldApp[]; beforeAdmission?: () => Promise<void> } = {}) {
  const docker = new FakeDocker();
  docker.load(parakeetImage, { title: "wyoming-whisper", version: "3.9.1" });
  const dataDir = await mkdtemp(join(tmpdir(), "sanctum-parakeet-"));
  const dev = await hostDev();
  // What the audit records of its changes.
  const audit: string[] = [];
  const services = createServices({
    operations: createOperations(),
    docker,
    store: await createServicesStateStore(dataDir),
    dataDir,
    hostDevDir: dev.root,
    totalMemory,
    cpus: () => 4,
    admitCoreService: async (service, save) => {
      await beforeAdmission?.();
      return capacity.admitService(service, async () => held, save);
    },
    log: () => {},
    onChange: () => {},
    onObserved: (service, before, after) => {
      const entry = serviceChange(service, before, after);
      if (entry) audit.push(`${entry.action} ${entry.reason ?? ""}`.trim());
    },
  });
  const capacity = createCapacity({
    dataDir,
    totalMemory,
    services: services.wanted,
    heldServices: services.held,
  });
  const server = createServer(
    { version: "dev-1" },
    { host: { docker, updates: {} as UpdateService, services } },
  );
  servers.push(server);
  return { audit, capacity, docker, services, server };
}

describe("Parakeet", () => {
  it("is a service for the core alone, with its model in a volume", () => {
    expect(findService(name)).toMatchObject({
      forApps: false,
      forCore: true,
      checkMemory: true,
      memoryMb: 1_400,
      url: parakeetUrl,
      largeImage: true,
      readyWhenHealthy: true,
      dataNeedsNoCopy: true,
      dataVolumes: [parakeetData],
    });
    expect(parakeetUrl).toBe("unix:///run/sanctum-parakeet/wyoming.sock");
    expect(findService(name)?.token).toBeUndefined();
  });

  it("decodes on every core but one, with as many threads", () => {
    expect(parakeetSpec({ cpus: 4 })).toMatchObject({
      image: "rhasspy/wyoming-whisper:3.9.1",
      cmd: [
        "--uri",
        parakeetUrl,
        "--data-dir",
        "/data",
        "--stt-library",
        "sherpa",
        "--model",
        "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8",
        "--cpu-threads",
        "3",
      ],
      volumes: [
        { name: "sanctum-parakeet-data", target: "/data" },
        { name: "sanctum-parakeet-socket", target: "/run/sanctum-parakeet" },
      ],
      cpus: 3,
    });
    expect(parakeetSpec({ cpus: 1 })).toMatchObject({ cpus: 1 });
    expect(parakeetSpec({ cpus: 1 }).cmd?.at(-1)).toBe("1");
    // No cap on its memory: one it ran out of would end every request.
    expect(parakeetSpec({ cpus: 4 }).memoryMb).toBeUndefined();
  });

  it("runs once healthy while the core wants it, and stops with its model kept", async () => {
    const { docker, services } = await setupHost();

    await services.wantForCore(name);
    await services.reconcile();
    const container = docker.container(containerName)!;
    expect(container.running).toBe(true);
    expect(container.networks[sanctumNetworkName]).toBeDefined();
    expect(container.options.HostConfig?.PortBindings).toBeUndefined();
    expect(container.options.HostConfig?.Tmpfs).toEqual({ "/tmp": "size=16m" });
    expect(container.options.Env).toContain("TMPDIR=/tmp");
    expect(container.options.Healthcheck).toMatchObject({
      Test: [
        "CMD",
        "/usr/src/.venv/bin/python3",
        "-c",
        expect.stringContaining("wyoming_faster_whisper.health_check"),
        "--uri",
        parakeetUrl,
      ],
      StartInterval: 1_000_000_000,
    });
    expect(container.options.HostConfig?.Binds).toEqual([
      "sanctum-parakeet-data:/data",
      "sanctum-parakeet-socket:/run/sanctum-parakeet",
    ]);
    expect(await services.endpoint(name)).toMatchObject({
      core: true,
      state: "running",
      url: parakeetUrl,
    });

    await services.releaseForCore(name);
    await services.reconcile();
    expect(docker.container(containerName)).toBeUndefined();
    expect(docker.volumes.has("sanctum-parakeet-data")).toBe(true);
  });

  it("lets model setup finish even when Docker marks it unhealthy", async () => {
    const { docker, services } = await setupHost();
    await services.wantForCore(name);
    await services.reconcile();
    const container = docker.container(containerName)!;
    container.health = "unhealthy";
    container.healthOutput = `${parakeetSetupProbe}\n`;

    await services.reconcile();
    expect(await services.endpoint(name)).toMatchObject({ state: "starting" });
    expect(await services.endpoint(name)).not.toHaveProperty("url");
    expect(docker.events).not.toContain(`restart ${containerName}`);

    // Once setup finishes, an unresponsive server is restarted as usual.
    container.healthOutput = "unhealthy: connection refused";
    await services.reconcile();
    expect(docker.events).toContain(`restart ${containerName}`);
  });

  it("gives the core the endpoint as soon as Docker reports it healthy", async () => {
    const { docker, services } = await setupHost();
    await services.wantForCore(name);
    await services.reconcile();
    const container = docker.container(containerName)!;
    container.health = "starting";
    await services.reconcile();
    expect(services.status(name)).toMatchObject({ state: "starting" });

    container.health = "healthy";
    expect(await services.endpoint(name)).toMatchObject({
      core: true,
      state: "running",
      url: parakeetUrl,
    });
  });

  it("waits, saying so once, while the apps leave too little memory", async () => {
    const { audit, services, server, docker } = await setupHost({
      held: [{ app: "sanctum.example", memoryMb: 2_000, isRunning: true }],
    });
    const ask = () =>
      server.inject({ method: "PUT", url: `/api/services/${name}/core` });
    const answer = await ask();

    expect(answer.statusCode).toBe(409);
    expect(answer.json().error).toMatch(/needs 1400 MB/);
    expect(services.wanted().has(name)).toBe(false);
    await services.reconcile();
    expect(docker.container(containerName)).toBeUndefined();
    // Status shows it waiting, with why.
    const waiting = { state: "waiting", problem: noMemoryProblem };
    expect(services.list().find((each) => each.name === name)).toMatchObject(
      waiting,
    );

    // The core asks again a minute later: nothing new to record.
    expect((await ask()).statusCode).toBe(409);
    await services.reconcile();
    expect(audit).toEqual([`service.wait ${noMemoryProblem}`]);

    // Once it isn't wanted, it's off, and nothing stopped.
    await services.releaseForCore(name);
    await services.reconcile();
    expect(services.list().find((each) => each.name === name)).toMatchObject({
      state: "off",
    });
    expect(audit).toEqual([`service.wait ${noMemoryProblem}`]);
  });

  it("clears the memory wait when a release queues behind admission", async () => {
    let finishCheck!: () => void;
    const checked = new Promise<void>((resolve) => (finishCheck = resolve));
    const checking = vi.fn(() => checked);
    const { services } = await setupHost({
      held: [{ app: "sanctum.example", memoryMb: 2_000, isRunning: true }],
      beforeAdmission: checking,
    });

    const wanted = services.wantForCore(name);
    await vi.waitFor(() => expect(checking).toHaveBeenCalledOnce());
    const released = services.releaseForCore(name);
    finishCheck();
    await expect(wanted).rejects.toMatchObject({ status: 409 });
    await released;
    await services.reconcile();

    expect(services.status(name)).toEqual({ name, apps: [], state: "off" });
  });

  it("starts once there is room when the core asks again", async () => {
    const held: HeldApp[] = [
      { app: "sanctum.example", memoryMb: 2_000, isRunning: true },
    ];
    const { audit, services, server, docker } = await setupHost({ held });
    const ask = () =>
      server.inject({ method: "PUT", url: `/api/services/${name}/core` });
    expect((await ask()).statusCode).toBe(409);
    held.length = 0;
    const admitted = await ask();
    expect(admitted.statusCode).toBe(200);
    expect(admitted.json().service).toEqual({
      name,
      apps: [],
      core: true,
      state: "starting",
    });
    await services.reconcile();
    expect(docker.container(containerName)?.running).toBe(true);
    expect(audit).toEqual([`service.wait ${noMemoryProblem}`, "service.start"]);
  });
});
