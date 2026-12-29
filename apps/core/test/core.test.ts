import { defineApp, toStaticManifest } from "@meetsanctum/app-sdk";
import { manifestDigest, manifestFileName } from "@meetsanctum/app-sdk/package";
import { coreSocketName, protocolVersion } from "@meetsanctum/app-sdk/protocol";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CoreConfig } from "../src/config.js";
import { createCore, type Core } from "../src/core.js";
import { openCoreDatabase } from "../src/database.js";
import { devices } from "../src/devices/schema.js";
import { createEntities } from "../src/entities/entities.js";
import { updatePendingFile } from "../src/update-pending.js";
import { workflows } from "../src/workflows/schema.js";
import { base } from "./app-apart-support.js";
import { appOnSocket } from "./app-link-support.js";
import {
  fakeManager,
  managerSocket,
  type SocketRequest,
} from "./manager-support.js";
import { hostId, testCore } from "./support.js";

// A whole core as a host starts and stops it (core.ts), through the steps of
// each phase of its lifecycle, against a manager that answers on its socket
// with no apps staged, over plain HTTP on a port of its own.

const cores = new Set<Core>();
const folders: string[] = [];
afterEach(async () => {
  for (const core of cores) await core.stop("signal");
  cores.clear();
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true });
  }
});

// What a manager with nothing staged says to each of the core's questions. It
// never signs a certificate.
function manager({ method, url }: SocketRequest) {
  if (method === "GET" && url === "/api/host") {
    return { status: 200, body: { id: hostId } };
  }
  if (method === "PUT" && url === "/api/claimed") return { status: 204 };
  if (method === "GET" && url.startsWith("/api/apps/staged")) {
    return { status: 200, body: { apps: {} } };
  }
  if (url === "/api/certificate") return { status: 503 };
  return { status: 404, body: { error: "not_found" } };
}

async function hostFolder() {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-core-"));
  folders.push(folder);
  return folder;
}

function configOf(
  dataDir: string,
  managerSocket: string,
  overrides: Partial<CoreConfig> = {},
): CoreConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    allowedOrigins: [],
    dataDir,
    plainHttp: true,
    officialAppsDir: join(dataDir, "no-catalog"),
    appsApart: [],
    packagesDir: join(dataDir, "no-packages"),
    kitDir: join(dataDir, "no-kit"),
    managerSocket,
    newHomeApps: ["sanctum.moods", "sanctum.natural-light", "sanctum.weather"],
    version: "1.2.3",
    ...overrides,
  };
}

function coreOf(
  config: CoreConfig,
  testReplacements?: Parameters<typeof createCore>[1]["testReplacements"],
) {
  const logs: string[] = [];
  const core = createCore(config, {
    log: (line) => logs.push(line),
    testReplacements,
  });
  cores.add(core);
  return { core, logs };
}

async function serving(config: CoreConfig) {
  const { core, logs } = coreOf(config);
  await core.start();
  const [address] = core.server!.addresses();
  const get = (path: string) =>
    fetch(`http://127.0.0.1:${address!.port}${path}`);
  return { core, logs, get };
}

describe("a whole core", () => {
  it("carries saved heating automations over before devices report during startup", async () => {
    const dataDir = await hostFolder();
    const database = openCoreDatabase(dataDir);
    const at = new Date("2026-12-01T12:00:00Z");
    try {
      database.db
        .insert(workflows)
        .values({
          id: "heating",
          name: "Heating",
          enabled: true,
          runMode: "single",
          graph: {
            version: 1,
            nodes: [
              {
                id: "starts",
                kind: "trigger",
                piece: "device",
                config: {
                  kind: "thermostat",
                  field: "heating",
                  operator: "is_on",
                  fromKnown: true,
                },
              },
              {
                id: "lights",
                kind: "step",
                piece: "lights",
                config: { place: { kind: "home" }, to: "on" },
              },
            ],
            edges: [{ from: "starts", to: "lights" }],
          },
          version: 1,
          createdAt: at,
          updatedAt: at,
        })
        .run();
    } finally {
      database.close();
    }
    const { core } = coreOf(configOf(dataDir, join(dataDir, "manager.sock")), {
      manager: {
        ...fakeManager().manager,
        hostId: () => hostId,
        reportClaimed: async () => undefined,
        stagedApps: async () => ({}),
        signCertificate: async () => {
          throw new Error("The test's manager signs no certificate");
        },
        close: () => undefined,
      },
      listens: false,
      ticking: false,
      async installApps({ modules }) {
        modules.devices.register("sanctum.example", {
          key: "radiator",
          name: "Radiator",
          type: "thermostat",
          capabilities: [
            {
              id: "thermostat",
              kind: "thermostat",
              features: {
                modes: ["off", "heat"],
                heat: { min: 7, max: 30, step: 0.5 },
              },
            },
          ],
        });
        for (const action of ["idle", "heating"]) {
          modules.devices.report("sanctum.example", {
            key: "radiator",
            states: {
              thermostat: {
                mode: "heat",
                temperature: 19,
                heatTarget: 20,
                coolTarget: null,
                action,
              },
            },
          });
        }
      },
    });

    await core.start();
    await core.lifecycle.backgroundWorkSettled();
    await core.modules!.workflows.settled();

    expect(core.modules!.workflows.runs("heating")).toMatchObject([
      {
        status: "succeeded",
        version: 2,
        trigger: { nodes: ["starts"] },
        steps: [{ node: "lights", status: "succeeded" }],
      },
    ]);
  });

  it.each(["module", "configuration"])(
    "keeps a staged app connected with its socket directory from %s and lets it start late during a writeout reported by the manager",
    async (socketDirectory) => {
      const app = defineApp({
        ...base,
        id: "sanctum.example",
        version: "1.0.0",
        permissions: [],
        actions: [],
      });
      const dataDir = await hostFolder();
      const packagesDir = join(dataDir, "packages");
      const appSockets = join(dataDir, "sockets");
      const packageFolder = join(packagesDir, app.id, app.version);
      const manifest = JSON.stringify(toStaticManifest(app));
      await mkdir(packageFolder, { recursive: true });
      await writeFile(join(packageFolder, manifestFileName), manifest);
      const container = `/api/apps/${app.id}/container`;
      const { socketPath, received } = await managerSocket((request) => {
        const { method, url } = request;
        if (url === "/api/host/writeout") {
          return {
            status: 200,
            body: { pendingBytes: 16_777_216, thresholdBytes: 8_388_608 },
          };
        }
        if (url === "/api/capabilities") {
          return {
            status: 200,
            body: { appContainers: true, memoryLimits: true },
          };
        }
        if (url.startsWith("/api/apps/staged")) {
          return {
            status: 200,
            body: {
              apps: { [app.id]: { version: app.version, folder: app.version } },
            },
          };
        }
        if (url === container) {
          return method === "PUT"
            ? { status: 200, body: { kept: false } }
            : { status: 200, body: { state: "running" } };
        }
        if (url === "/api/apps/updates")
          return { status: 200, body: { updates: {} } };
        return manager(request);
      });
      const appTimeoutMs = 2_000;
      const { core, logs } = coreOf(
        configOf(dataDir, socketPath, {
          packagesDir,
          newHomeApps: [app.id],
          ...(socketDirectory === "configuration"
            ? { appSocketsDir: appSockets }
            : {}),
        }),
        {
          moduleOptions: {
            ...(socketDirectory === "module" ? { appSockets } : {}),
            appTimeoutMs,
          },
        },
      );
      await core.start();
      await vi.waitFor(() => {
        expect(logs).toContainEqual(
          expect.stringContaining("host: writing out"),
        );
        expect(received).toContainEqual(
          expect.objectContaining({ method: "PUT", url: container }),
        );
      });

      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const runner = await appOnSocket(
          join(appSockets, app.id, coreSocketName),
        );
        const welcome = once(runner.socket, "data");
        runner.say({
          type: "hello",
          protocol: protocolVersion,
          app: app.id,
          version: app.version,
          manifest: manifestDigest(manifest),
        });
        await welcome;
        expect(runner.heard[0]?.type).toBe("welcome");
        await vi.advanceTimersByTimeAsync(120_001);
        expect(logs).toContainEqual(
          expect.stringContaining("isn't ready yet while the host writes out"),
        );

        const startSent = once(runner.socket, "data");
        runner.say({ type: "ready" });
        await startSent;
        const start = runner.heard.find(
          (message) => message.type === "call" && message.body.kind === "start",
        );
        if (start?.type !== "call")
          throw new Error("The app did not receive its start call");

        await vi.advanceTimersByTimeAsync(appTimeoutMs + 1);
        expect(core.modules!.apps.info(app.id)?.state).toBe("starting");
        runner.say({ type: "answer", call: start.id, outcome: { ok: true } });
        await vi.waitFor(() => {
          expect(core.modules!.apps.info(app.id)?.state).toBe("running");
        });
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each(["an entity", "a device"])(
    "keeps an app that reported %s before its first start finished",
    async (reported) => {
      const dataDir = await hostFolder();
      const { socketPath } = await managerSocket(manager);
      const optional = "sanctum.example";
      const database = openCoreDatabase(dataDir);
      try {
        if (reported === "an entity") {
          createEntities(database.db).publish(optional, {
            type: "example",
            key: "one",
            name: "Example",
            state: {},
          });
        } else {
          const at = new Date("2026-11-17T10:00:00Z");
          database.db
            .insert(devices)
            .values({
              id: "example-device",
              driver: optional,
              key: "one",
              driverName: "Example",
              availability: "offline",
              createdAt: at,
              updatedAt: at,
            })
            .run();
        }
      } finally {
        database.close();
      }

      const { core } = await serving(configOf(dataDir, socketPath));

      await vi.waitFor(() =>
        expect(core.modules!.apps.hasInstalled()).toBe(true),
      );
      expect([...core.modules!.addedApps.ids()]).toEqual([optional]);
      if (reported === "an entity") {
        expect(
          core.modules!.entities.list().map((entity) => entity.app),
        ).toEqual([optional]);
      }
    },
  );

  it("starts through its named steps, serves, and the next core on its data knows it stopped", async () => {
    const dataDir = await hostFolder();
    const { socketPath, received } = await managerSocket(manager);
    const config = configOf(dataDir, socketPath);

    const first = await serving(config);
    expect(
      first.logs.filter((line) => line.startsWith("core: ")).slice(0, 3),
    ).toEqual([
      "core: starting",
      "core: starting: open core.db",
      "core: starting: load the home's id",
    ]);
    expect(first.logs).toContain("core: starting: listen");
    expect(first.logs.at(-1)).toBe("core: running");
    const health = await first.get("/api/health");
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({
      service: "core",
      status: "ok",
      version: "1.2.3",
      updatePending: false,
      phase: "running",
      readiness: "everyone",
    });
    await vi.waitFor(() =>
      expect(received).toContainEqual(
        expect.objectContaining({ method: "PUT", url: "/api/claimed" }),
      ),
    );

    expect(await first.core.stop("signal")).toEqual({
      code: 0,
      failedSteps: [],
    });
    expect(first.core.lifecycle.phase()).toBe("stopped");
    expect(first.logs).toContain("core: stopping: close core.db");
    expect(first.logs.at(-1)).toBe("core: stopped (0)");

    const next = await serving(config);
    const starts = next.core
      .modules!.activity.page({ limit: 10 })
      .entries.filter((entry) => entry.action === "sanctum.start")
      .map((entry) => entry.detail);
    expect(starts).toEqual([
      { version: "1.2.3", stoppedAt: expect.any(String), unexpected: false },
      { version: "1.2.3", stoppedAt: null, unexpected: false },
    ]);
  });

  it("runs the steps a test's core runs, each by the same name", async () => {
    const dataDir = await hostFolder();
    const { socketPath } = await managerSocket(manager);
    const host = await serving(configOf(dataDir, socketPath));
    const test = await testCore();
    await host.core.stop("signal");
    await test.stop();

    const stepsOf = (lines: string[]) =>
      lines.filter((line) => /^core: (starting|stopping): /.test(line));
    expect(stepsOf(test.lifecycleLogs)).toEqual(stepsOf(host.logs));
    expect(stepsOf(host.logs)).toContain("core: stopping: close core.db");
    // The test's own log holds only the modules' lines.
    expect(test.logs.filter((line) => line.startsWith("core: "))).toEqual([]);
    // Nothing was published before the bus's followers were set or after
    // it closed.
    expect(host.logs.filter((line) => line.startsWith("events: "))).toEqual([]);
  });

  it("answers only its health check until the manager commits its update", async () => {
    const dataDir = await hostFolder();
    const { socketPath } = await managerSocket(manager);
    await writeFile(join(dataDir, updatePendingFile), "update-1");

    const { core, get, logs } = await serving(configOf(dataDir, socketPath));
    expect(core.lifecycle.readiness()).toBe("healthOnly");
    expect(await (await get("/api/health")).json()).toMatchObject({
      updatePending: true,
      phase: "running",
      readiness: "healthOnly",
    });
    const refused = await get("/api/places");
    expect(refused.status).toBe(503);
    expect(await refused.json()).toEqual({ error: "update_pending" });
    expect(logs).toContain("core: on trial");
    expect(logs).toContainEqual(
      expect.stringContaining("waiting for the update to commit"),
    );

    await rm(join(dataDir, updatePendingFile));
    await vi.waitFor(
      async () =>
        expect(await (await get("/api/health")).json()).toMatchObject({
          updatePending: false,
          readiness: "everyone",
        }),
      { timeout: 5_000, interval: 100 },
    );
    expect(logs).toContain("core: the update committed");
    expect((await get("/api/places")).status).not.toBe(503);
  });

  it("stops while it waits for its certificate, and never serves", async () => {
    const dataDir = await hostFolder();
    const { socketPath } = await managerSocket(manager);
    const { core, logs } = coreOf(
      configOf(dataDir, socketPath, { plainHttp: false }),
    );

    const starting = core.start();
    await vi.waitFor(() =>
      expect(logs).toContain("core: starting: wait for the certificate"),
    );
    expect(core.lifecycle.phase()).toBe("starting");

    expect(await core.stop("signal")).toEqual({ code: 0, failedSteps: [] });
    await starting;
    expect(core.lifecycle.phase()).toBe("stopped");
    expect(core.server).toBeUndefined();
    expect(logs).not.toContain("core: running");
    expect(logs).not.toContain("core: starting: listen");
  });

  it("stops once: a second signal waits for the first stop", async () => {
    const dataDir = await hostFolder();
    const { socketPath } = await managerSocket(manager);
    const { core, logs } = await serving(configOf(dataDir, socketPath));

    const first = core.stop("signal");
    const second = core.stop("signal");

    expect(second).toBe(first);
    await second;
    expect(logs.filter((line) => line === "core: stopping (signal)")).toEqual([
      "core: stopping (signal)",
    ]);
  });

  it("stops with exit code 1 when it can't open its database", async () => {
    const folder = await hostFolder();
    const notAFolder = join(folder, "core-data");
    await writeFile(notAFolder, "");
    const { socketPath } = await managerSocket(manager);
    const { core } = coreOf(configOf(notAFolder, socketPath));

    await core.start();

    expect(await core.stopped).toEqual({
      code: 1,
      failedSteps: ["open core.db"],
    });
  });
});
