import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createCapacity, type HeldApp } from "../src/apps/capacity.js";
import { sanctumNetworkName } from "../src/core-container.js";
import { createOperations } from "../src/operations.js";
import {
  parakeetData,
  parakeetImage,
  parakeetSpec,
  parakeetUrl,
} from "../src/services/parakeet.js";
import { findService } from "../src/services/registry.js";
import { createServer } from "../src/server.js";
import { createServices } from "../src/services/services.js";
import { createServicesStateStore } from "../src/services/state.js";
import type { UpdateService } from "../src/update/service.js";
import { FakeDocker } from "./fake-docker.js";
import { hostDev } from "./host-dev.js";

// Parakeet, which the core wants for itself to hear open speech: no app asks
// for it, and the core reaches it on the `sanctum` network.

const name = "parakeet";
const containerName = "sanctum-parakeet";
const totalMemory = () => 4096 * 1024 * 1024;

const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function home({ held = [] }: { held?: HeldApp[] } = {}) {
  const docker = new FakeDocker();
  docker.load(parakeetImage, { title: "wyoming-whisper", version: "3.9.1" });
  const dataDir = await mkdtemp(join(tmpdir(), "sanctum-parakeet-"));
  const dev = await hostDev();
  const services = createServices({
    operations: createOperations(),
    docker,
    store: await createServicesStateStore(dataDir),
    dataDir,
    hostDevDir: dev.root,
    totalMemory,
    cpus: () => 4,
    admitCoreService: (service, save) =>
      capacity.admitService(service, async () => held, save),
    log: () => {},
    onChange: () => {},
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
  return { capacity, docker, services, server };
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
    expect(parakeetUrl).toBe("tcp://sanctum-parakeet:10300");
    expect(findService(name)?.token).toBeUndefined();
  });

  it("decodes on every core but one, with as many threads", () => {
    expect(parakeetSpec({ cpus: 4 })).toMatchObject({
      image: "rhasspy/wyoming-whisper:3.9.1",
      cmd: [
        "--stt-library",
        "sherpa",
        "--model",
        "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8",
        "--cpu-threads",
        "3",
      ],
      volumes: [{ name: "sanctum-parakeet-data", target: "/data" }],
      cpus: 3,
    });
    expect(parakeetSpec({ cpus: 1 })).toMatchObject({ cpus: 1 });
    expect(parakeetSpec({ cpus: 1 }).cmd?.at(-1)).toBe("1");
    // No cap on its memory: one it ran out of would end every request.
    expect(parakeetSpec({ cpus: 4 }).memoryMb).toBeUndefined();
  });

  it("runs once healthy while the core wants it, and stops with its model kept", async () => {
    const { docker, services } = await home();

    await services.wantForCore(name);
    await services.reconcile();
    const container = docker.container(containerName)!;
    expect(container.running).toBe(true);
    expect(container.networks[sanctumNetworkName]).toBeDefined();
    expect(container.options.HostConfig?.PortBindings).toBeUndefined();
    expect(container.options.Healthcheck).toMatchObject({
      Test: [
        "CMD",
        "/usr/src/.venv/bin/python3",
        "-m",
        "wyoming_faster_whisper.health_check",
      ],
      StartInterval: 1_000_000_000,
    });
    expect(container.options.HostConfig?.Binds).toEqual([
      "sanctum-parakeet-data:/data",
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

  it("refuses a new request when the apps leave too little memory", async () => {
    const { services, server, docker } = await home({
      held: [{ app: "sanctum.example", memoryMb: 2_000, isRunning: true }],
    });
    const answer = await server.inject({
      method: "PUT",
      url: `/api/services/${name}/core`,
    });

    expect(answer.statusCode).toBe(409);
    expect(answer.json().error).toMatch(/needs 1400 MB/);
    expect(services.wanted().has(name)).toBe(false);
    await services.reconcile();
    expect(docker.container(containerName)).toBeUndefined();
  });
});
