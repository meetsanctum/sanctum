import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { managedLabels } from "../src/docker-resources.js";
import { createOperations } from "../src/operations.js";
import { serviceContainerName } from "../src/services/containers.js";
import {
  serviceDefinitions,
  type ServiceDefinition,
} from "../src/services/registry.js";
import { createServices } from "../src/services/services.js";
import { createServicesStateStore } from "../src/services/state.js";
import { FakeDocker } from "./fake-docker.js";

vi.mock("../src/durable.js", async (original) => ({
  ...(await original<typeof import("../src/durable.js")>()),
  syncFileSystem: async () => {},
}));

const name = "example";
const app = "sanctum.example";
const service = serviceContainerName(name);
const holderName = "sanctum-service-example-holder";
const helperName = "sanctum-service-example-rules";
const image = "example:2";
const oldImage = "example:1";
const managerImage = "manager:test";
const volume = "sanctum-example-data";
const definition: ServiceDefinition = {
  name,
  forApps: true,
  needs: [],
  memoryMb: 64,
  lan: {
    app,
    network: "example-lan",
    scopes: ["udp"],
    prefixes: ["192.168.1.0/24"],
  },
  spec: () => ({ image, volumes: [{ name: volume, target: "/data" }] }),
};

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function setup(spec = definition.spec) {
  const previous = serviceDefinitions.splice(0, serviceDefinitions.length, {
    ...definition,
    spec,
  });
  cleanups.push(() => {
    serviceDefinitions.splice(0, serviceDefinitions.length, ...previous);
  });
  const dataDir = await mkdtemp(join(tmpdir(), "sanctum-service-lan-"));
  cleanups.push(() => rm(dataDir, { recursive: true, force: true }));
  const docker = new FakeDocker();
  docker.load(image, { title: name, version: "2" });
  docker.load(oldImage, { title: name, version: "1" });
  docker.load(managerImage, { title: "sanctum-manager", version: "test" });
  docker.networks.set(definition.lan!.network, {
    ...managedLabels("service-lan"),
    "sanctum.service": name,
  });
  let result = {
    code: 0,
    output: JSON.stringify({
      nftables: ["input", "output", "forward"].map((hook) => ({
        chain: { hook, policy: "drop" },
      })),
    }),
  };
  docker.onRun = (options) =>
    options.Labels?.["sanctum.role"] === "service-rules" ? result : null;
  const start = async () => {
    const store = await createServicesStateStore(dataDir);
    const operations = createOperations();
    const services = createServices({
      docker,
      store,
      dataDir,
      hostDevDir: dataDir,
      managerImage: async () => managerImage,
      operations,
      log: vi.fn(),
    });
    await services.start();
    return { services, store, operations };
  };
  const manager = await start();
  await manager.services.need(name, app, definition.lan!.scopes);
  return {
    ...manager,
    docker,
    start,
    setResult: (next: typeof result) => {
      result = next;
    },
  };
}

function expectBefore(events: string[], first: string, second: string) {
  expect(events).toContain(first);
  expect(events).toContain(second);
  expect(events.indexOf(first)).toBeLessThan(events.indexOf(second));
}

it("allocates no network while waiting for a prerequisite", async () => {
  const { docker, services } = await setup(() => ({
    problem: "A prerequisite is absent",
  }));
  await services.reconcile();
  expect(services.status(name).state).toBe("waiting");
  expect(docker.container(service)).toBeUndefined();
  expect(docker.container(holderName)).toBeUndefined();
  expect(docker.events).not.toContain(`start ${holderName}`);
});

it("releases the network during prerequisite waits without rolling back a healthy image trial", async () => {
  let waiting = false;
  const { docker, services, store } = await setup((context) =>
    waiting
      ? { problem: "A prerequisite is absent" }
      : definition.spec(context),
  );
  docker.volumes.set(volume, managedLabels(name));
  docker.volumeData.set(volume, "original data");
  await store.update((draft) => {
    draft.images = { [name]: oldImage };
  });
  await services.reconcile();
  docker.volumeData.set(volume, "migrated data");
  for (let count = 0; count < 4; count++) {
    waiting = true;
    docker.events = [];
    await services.reconcile();
    await services.reconcile();
    expect(services.status(name).state).toBe("waiting");
    expect(docker.container(service)).toBeUndefined();
    expect(docker.container(holderName)).toBeUndefined();
    expectBefore(docker.events, `stop ${service}`, `remove ${holderName}`);
    waiting = false;
    await services.reconcile();
    expect(docker.container(service)?.running).toBe(true);
    expect(docker.imageOf(service)?.tags.has(image)).toBe(true);
    expect(docker.volumeData.get(volume)).toBe("migrated data");
    expect(store.current().imageChanges?.[name]?.status).toBe("checking");
    expect(store.current().imageChanges?.[name]?.exits).toBeUndefined();
  }
});

it.each(["holder restart", "manager restart"])(
  "confirms fresh filtering before restarting the service after a %s",
  async (restart) => {
    const { docker, services, start } = await setup();
    await services.reconcile();
    const original = docker.container(holderName)!;
    expect(docker.container(service)?.running).toBe(true);
    docker.events = [];
    await services.reconcile();
    expect(docker.events).toEqual([]);
    let current = services;
    if (restart === "holder restart") {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 1000 });
      await docker.getContainer(original.id).restart();
      expect(docker.container(holderName)?.id).toBe(original.id);
    } else current = (await start()).services;
    const getContainer = docker.getContainer.bind(docker);
    let confirm!: () => void;
    const confirmation = new Promise<void>((resolve) => {
      confirm = resolve;
    });
    vi.spyOn(docker, "getContainer").mockImplementation((id) => {
      const container = getContainer(id);
      return {
        ...container,
        wait: async () => {
          await confirmation;
          return { StatusCode: 0 };
        },
      };
    });
    docker.events = [];
    const recovering = current.reconcile();
    await vi.waitFor(() =>
      expect(docker.events).toContain(`start ${helperName}`),
    );
    expect(docker.container(service)).toBeUndefined();
    expect(docker.events).not.toContain(`start ${service}`);
    confirm();
    await recovering;
    const holder = docker.container(holderName)!;
    expect(holder.id).not.toBe(original.id);
    expect(docker.container(service)?.options.HostConfig?.NetworkMode).toBe(
      `container:${holder.id}`,
    );
    expect(docker.container(service)?.running).toBe(true);
    expectBefore(docker.events, `stop ${service}`, `remove ${holderName}`);
    expectBefore(docker.events, `remove ${helperName}`, `start ${service}`);
  },
);

it("rejects saved network grants after the network definition disappears across a manager restart", async () => {
  const { docker, services, start } = await setup();
  await services.reconcile();
  expect(docker.container(service)?.running).toBe(true);
  expect(docker.container(holderName)?.running).toBe(true);

  delete serviceDefinitions[0]!.lan;
  docker.events = [];
  const restarted = await start();
  expect(restarted.store.current().serviceLan?.[name]).toEqual(["udp"]);
  await restarted.services.reconcile();

  expect(restarted.services.status(name)).toMatchObject({
    state: "failed",
    problem: "Missing or incompatible service network grants",
  });
  expect(docker.container(service)).toBeUndefined();
  expect(docker.container(holderName)).toBeUndefined();
  expect(docker.events).toContain(`remove ${service}`);
  expect(docker.events).toContain(`remove ${holderName}`);
  expect(docker.events).not.toContain(`create ${service} 2`);
  expect(docker.events).not.toContain(`start ${service}`);
});

it("finishes an interrupted data restore before waiting without a network holder", async () => {
  let waiting = false;
  const { docker, services, store } = await setup((context) =>
    waiting
      ? { problem: "A prerequisite is absent" }
      : definition.spec(context),
  );
  docker.volumes.set(volume, managedLabels(name));
  docker.volumeData.set(volume, "original data");
  await store.update((draft) => {
    draft.images = { [name]: oldImage };
  });
  await services.reconcile();
  docker.volumeData.set(volume, "migrated data");
  await store.update((draft) => {
    draft.imageChanges![name]!.status = "restoring";
  });
  waiting = true;
  await services.reconcile();
  expect(services.status(name).state).toBe("waiting");
  expect(docker.container(service)).toBeUndefined();
  expect(docker.container(holderName)).toBeUndefined();
  expect(docker.volumeData.get(volume)).toBe("original data");
  expect(store.current().imageChanges?.[name]?.status).toBe("kept-back");
});

it.each(["incompatible", "released"])(
  "withdraws %s grants even if an interrupted restore has to wait for its backup",
  async (grants) => {
    const { docker, services, store, start } = await setup();
    docker.volumes.set(volume, managedLabels(name));
    docker.volumeData.set(volume, "original data");
    await store.update((draft) => {
      draft.images = { [name]: oldImage };
    });
    await services.reconcile();
    docker.volumeData.set(volume, "partially restored data");
    await store.update((draft) => {
      draft.imageChanges![name]!.status = "restoring";
      if (grants === "incompatible") draft.serviceLan![name] = ["udp", "ipv6"];
      else {
        delete draft.apps[name];
        delete draft.serviceLan![name];
      }
    });
    const restarted = await start();
    expect(await restarted.operations.current()).toMatchObject({
      kind: "service-image",
      service: name,
    });
    docker.events = [];
    const { backup } = store.current().imageChanges![name]!;
    await rename(backup, backup + ".unavailable");
    await restarted.services.reconcile();

    expect(restarted.services.status(name).state).toBe("failed");
    expect(docker.container(service)).toBeUndefined();
    expect(docker.container(holderName)).toBeUndefined();
    expect(docker.volumeData.get(volume)).toBe("partially restored data");
    expect(restarted.store.current().imageChanges?.[name]?.status).toBe(
      "restoring",
    );

    await rename(backup + ".unavailable", backup);
    await restarted.services.reconcile();
    expect(docker.volumeData.get(volume)).toBe("original data");
    expect(restarted.store.current().imageChanges?.[name]?.status).toBe(
      "kept-back",
    );
    expect(await restarted.operations.current()).toBeNull();
    if (grants === "incompatible") {
      expect(restarted.services.status(name)).toMatchObject({
        state: "failed",
        problem: "Missing or incompatible service network grants",
      });
    } else expect(restarted.services.status(name).state).toBe("off");
    expect(docker.container(service)).toBeUndefined();
    expect(docker.container(holderName)).toBeUndefined();
    expect(docker.events).not.toContain(`start ${service}`);
  },
);

it("removes a stale network holder when the last demand is released after the network definition disappears", async () => {
  const { docker, services, start } = await setup();
  await services.reconcile();
  expect(docker.container(holderName)?.running).toBe(true);
  delete serviceDefinitions[0]!.lan;
  const restarted = await start();
  // This registry has no broker to confirm an ordinary service's release.
  await expect(restarted.services.release(name, app)).rejects.toThrow(
    "The broker has not confirmed the service revocation",
  );
  expect(restarted.store.current().apps[name]).toBeUndefined();
  expect(restarted.store.current().serviceLan?.[name]).toBeUndefined();
  docker.events = [];
  await restarted.services.reconcile();

  expect(restarted.services.status(name).state).toBe("off");
  expect(docker.container(service)).toBeUndefined();
  expect(docker.container(holderName)).toBeUndefined();
  expectBefore(docker.events, `remove ${service}`, `remove ${holderName}`);
});

it.each([
  { code: 1, output: "nft failed" },
  {
    code: 0,
    output: JSON.stringify({
      nftables: ["input", "output"].map((hook) => ({
        chain: { hook, policy: "drop" },
      })),
    }),
  },
])(
  "removes the holder and prevents service startup after an unconfirmed filter: %j",
  async (result) => {
    const { docker, services, setResult } = await setup();
    setResult(result);
    await services.reconcile();
    expect(services.status(name).state).toBe("failed");
    expect(docker.container(service)).toBeUndefined();
    expect(docker.container(holderName)).toBeUndefined();
    expect(docker.container(helperName)).toBeUndefined();
    expect(docker.events).not.toContain(`start ${service}`);
    expect(docker.events).toContain(`remove ${holderName}`);
  },
);

it("restores the previous image and data after three manager-driven service restarts, including across a manager restart", async () => {
  const { docker, services, store, start } = await setup();
  docker.volumes.set(volume, managedLabels(name));
  docker.volumeData.set(volume, "original data");
  await store.update((draft) => {
    draft.images = { [name]: oldImage };
  });
  docker.onStart = (container, version) => {
    if (container === service && version === "2")
      docker.volumeData.set(volume, "migrated data");
  };
  await services.reconcile();
  expect(docker.volumeData.get(volume)).toBe("migrated data");
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  for (let count = 1; count <= 2; count++) {
    vi.setSystemTime(Date.now() + 1000);
    docker.exit(service, { exitCode: 1 });
    await services.reconcile();
    expect(docker.container(service)?.restartCount).toBe(0);
    expect(store.current().imageChanges?.[name]?.exits?.count).toBe(count);
    expect(docker.imageOf(service)?.tags.has(image)).toBe(true);
  }
  const restarted = await start();
  // The new manager replaces the network holder before running the service.
  await restarted.services.reconcile();
  vi.setSystemTime(Date.now() + 1000);
  docker.exit(service, { exitCode: 1 });
  await restarted.services.reconcile();
  expect(docker.imageOf(service)?.tags.has(oldImage)).toBe(true);
  expect(docker.volumeData.get(volume)).toBe("original data");
  expect(restarted.store.current().imageChanges?.[name]?.status).toBe(
    "kept-back",
  );
});
