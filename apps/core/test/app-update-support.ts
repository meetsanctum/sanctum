import {
  toStaticManifest,
  type AppDefinition,
  type StaticManifest,
} from "@meetsanctum/app-sdk";
import { manifestDigest } from "@meetsanctum/app-sdk/package";
import { coreSocketName } from "@meetsanctum/app-sdk/protocol";
import { runSession } from "@meetsanctum/app-sdk/runner-session";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, vi } from "vitest";

import { appUpdates, appVersions } from "../src/app-host/schema.js";
import { createAppVersions } from "../src/app-host/versions.js";
import { cleanUps } from "./app-apart-support.js";
import { fakeManager } from "./manager-support.js";
import { testCore, type TestCore } from "./support.js";

// Apps that run apart at several versions, with a container as a session in this
// process: a core is started on one version, then another on the next, as a core
// update brings it, with the same data.

export const folderOf = (app: AppDefinition) => `${app.version}+test`;

// A home whose app runs apart at one version after another. The runner
// migrates its database from migrationsFolder, as its package brings them.
export async function versions(options: { migrationsFolder?: string } = {}) {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-versions-"));
  cleanUps.push(() => rm(folder, { recursive: true, force: true }));
  const fake = fakeManager();
  const staged = new Map<string, AppDefinition>();
  // Folders of versions built for a protocol before this core's, as a core's
  // update leaves them: their manifests don't say which they speak.
  const olderProtocol = new Set<string>();
  const appApiRanges = new Map<string, string>();
  const packageOf = (
    definition: AppDefinition,
    folder = folderOf(definition),
  ) => {
    staged.set(folder, definition);
    const manifest: Partial<StaticManifest> = toStaticManifest(definition);
    if (olderProtocol.has(folder)) delete manifest.protocol;
    if (appApiRanges.has(folder)) manifest.core = appApiRanges.get(folder)!;
    const text = JSON.stringify(manifest);
    return {
      apart: {
        manifest: JSON.parse(text),
        digest: manifestDigest(text),
        folder,
      },
      origin: "official" as const,
    };
  };
  let dataDir: string | undefined;
  // How many more times a package can't be read.
  let unreadable = 0;
  const containers: string[] = [];
  let container: ReturnType<typeof runSession> | undefined;
  // The package the manager started it from.
  let runsFrom: string | undefined;
  const stopContainer = async () => {
    const session = container;
    container = undefined;
    runsFrom = undefined;
    await session?.shutdown(50);
  };

  const runContainer = (definition: AppDefinition, onLoad?: () => void) => {
    const text = JSON.stringify(toStaticManifest(definition));
    const session = runSession({
      appId: definition.id,
      socket: join(folder, definition.id, coreSocketName),
      database: join(folder, "app.db"),
      package: {
        version: definition.version,
        manifest: manifestDigest(text),
        load: async () => {
          onLoad?.();
          return {
            app: definition,
            ...(options.migrationsFolder
              ? { migrationsFolder: options.migrationsFolder }
              : {}),
          };
        },
      },
    });
    container = session;
    cleanUps.push(() => session.shutdown(50));
  };
  const manager = {
    ...fake.manager,
    // One running that package goes on when the core asks, as the manager keeps
    // one it would make the same way.
    async startAppContainer(
      _app: string,
      spec: { folder: string; keep?: boolean },
    ) {
      if (spec.keep && container && runsFrom === spec.folder) {
        return { kept: true };
      }
      await stopContainer();
      containers.push(spec.folder);
      runContainer(staged.get(spec.folder)!);
      runsFrom = spec.folder;
      return { kept: false };
    },
    async stopAppContainer() {
      await stopContainer();
    },
    // The manager stops it first, as the real one does.
    async beginAppUpdate(
      ...args: Parameters<typeof fake.manager.beginAppUpdate>
    ) {
      await stopContainer();
      await fake.manager.beginAppUpdate(...args);
    },
    async undoAppUpdate(
      ...args: Parameters<typeof fake.manager.undoAppUpdate>
    ) {
      await stopContainer();
      await fake.manager.undoAppUpdate(...args);
    },
    appContainer: async () => ({
      state: container ? ("running" as const) : ("stopped" as const),
    }),
  };

  let latest: TestCore | undefined;

  // A core with this version of the app, as its image would bring it. There's only
  // ever one core, so the one before has gone.
  async function coreWith(
    definition: AppDefinition,
    options: {
      onTrial?: boolean;
      folder?: string;
      beforeLoad?: () => Promise<void>;
      retryAfterMs?: number;
      quietMs?: number;
      // No app at all, as a core whose image brings none.
      none?: boolean;
      // Whether every permission it asks for is granted first, as most
      // tests want; otherwise the core answers them as a home's does.
      allowed?: boolean;
    } = {},
  ) {
    await latest?.apps.close();
    const core: TestCore = await testCore({
      ...(dataDir ? { dataDir } : {}),
      appSockets: folder,
      appTimeoutMs: 2_000,
      supervision: {
        restartPausesMs: [1],
        waitPausesMs: [5],
        connectWithinMs: 5_000,
        quietMs: options.quietMs,
      },
      appUpdates: {
        turnPauseMs: 5,
        settleMs: 0,
        catchUpPauseMs: 5,
        retryAfterMs: options.retryAfterMs ?? 60_000,
        loadPackage: async (_appId, version) => {
          if (unreadable > 0) {
            unreadable -= 1;
            throw new Error("The package can't be read just now");
          }
          await options.beforeLoad?.();
          const older = staged.get(version);
          if (!older) {
            throw Object.assign(new Error(`Nothing is staged in ${version}`), {
              code: "ENOENT",
            });
          }
          return packageOf(older, version);
        },
      },
      manager,
      allowed: options.allowed,
      apart: options.none ? [] : [packageOf(definition, options.folder)],
      ...(options.onTrial ? { onTrial: true } : {}),
    });
    dataDir = core.dataDir;
    latest = core;
    cleanUps.push(() => core.apps.close());
    return core;
  }

  // A home from a release whose core ran this app in its own process: the
  // version it last started there, with no folder, and its file in the core's
  // data, for its first move to take in.
  async function ranInTheCore(definition: AppDefinition) {
    const core = await coreWith(definition, { none: true });
    createAppVersions(core.db).started(toStaticManifest(definition));
    await mkdir(join(core.dataDir, "apps"), { recursive: true });
    await writeFile(
      join(core.dataDir, "apps", `${definition.id}.db`),
      "as it was",
    );
    return core;
  }

  return {
    coreWith,
    removePackage: (folder: string) => staged.delete(folder),
    ranInTheCore,
    containers,
    calls: fake.calls,
    manager,
    journal: fake.updates,
    stopContainer,
    // A container running without this asking the manager for it, which says when
    // the core has welcomed it.
    runContainer,
    stage: (definition: AppDefinition) => void packageOf(definition),
    builtForAnOlderProtocol: (definition: AppDefinition) =>
      void olderProtocol.add(folderOf(definition)),
    builtForAppApi: (definition: AppDefinition, range: string) =>
      void appApiRanges.set(folderOf(definition), range),
    packagesUnreadableFor: (times: number) => {
      unreadable = times;
    },
    packageOf,
    // A power cut: the core and its app go with no goodbye.
    async powerCut(core: TestCore) {
      await core.apps.close();
      await stopContainer();
    },
  };
}

export const stateOf = (core: TestCore, id: string) =>
  core.apps.list().find((app) => app.id === id)!;

export const running = (core: TestCore, id: string) =>
  vi.waitFor(() => expect(stateOf(core, id).state).toBe("running"), {
    timeout: 4_000,
  });

export const rowOf = (core: TestCore) =>
  core.db.select().from(appUpdates).get();

export const committedOf = (core: TestCore) =>
  core.db.select().from(appVersions).get();

// What the activity log says of its changes of version, oldest first.
export const versionEntries = (core: TestCore) =>
  core.activity
    .recent()
    .filter((entry) => entry.action.startsWith("version."))
    .reverse()
    .map(({ action, outcome, reason, kind, actor, subjectId, detail }) => ({
      action,
      outcome,
      reason,
      kind,
      actor,
      subjectId,
      detail,
    }));
