import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { InstalledApp } from "../src/app-host/installed.js";
import { createAppSettings } from "../src/app-host/settings.js";
import { createAppUpdates } from "../src/app-host/updates.js";
import { createAppVersions } from "../src/app-host/versions.js";
import { openCoreDatabase } from "../src/database.js";
import { manifest } from "./app-supervisor-support.js";
import { fakeManager } from "./manager-support.js";

const dispose: (() => void)[] = [];

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  for (const clean of dispose.splice(0).reverse()) clean();
  vi.useRealTimers();
});

function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "sanctum-update-"));
  dispose.push(() => rmSync(dataDir, { recursive: true, force: true }));
  const { db, close } = openCoreDatabase(dataDir);
  dispose.push(close);

  const { manager } = fakeManager();
  const begin = vi.spyOn(manager, "beginAppUpdate");
  const versions = createAppVersions(db);
  const log = vi.fn();
  const launch = vi.fn();
  const updates = createAppUpdates({
    db,
    dataDir,
    manager,
    versions,
    settings: createAppSettings(db),
    log,
    now: () => new Date(),
    loadPackage: async () => {
      throw new Error("No previous package");
    },
    settleMs: 50,
    turnPauseMs: 100,
  });
  dispose.push(updates.close);
  updates.use({
    launch,
    waits: vi.fn(),
    replace: vi.fn(),
    announce: vi.fn(),
    isCurrent: () => true,
  });

  function arrive(id = "sanctum.example") {
    versions.started({ ...manifest, id });
    const entry = {
      manifest: { ...manifest, id, version: "2.0.0" },
      apartIn: "2.0.0+test",
    } as unknown as InstalledApp;
    updates.arrive(entry);
    return entry;
  }

  return { db, begin, launch, log, updates, arrive };
}

it("lets the next app update after a failed copy releases the slot", async () => {
  const { begin, launch, arrive } = setup();
  const first = arrive("sanctum.example.first");
  const second = arrive("sanctum.example.second");
  begin.mockRejectedValueOnce(new Error("The database copy failed"));

  await vi.advanceTimersByTimeAsync(50);
  expect(begin.mock.calls.map(([id]) => id)).toEqual([
    first.manifest.id,
    second.manifest.id,
  ]);
  expect(launch).toHaveBeenCalledExactlyOnceWith(second, true);

  await vi.advanceTimersByTimeAsync(100);
  expect(begin.mock.calls[2]?.[0]).toBe(first.manifest.id);
});

it("skips an app turned off before its turn and keeps its update queued", async () => {
  const { begin, launch, updates, arrive } = setup();
  const entry = arrive();
  entry.off = true;

  await vi.advanceTimersByTimeAsync(50);
  expect(begin).not.toHaveBeenCalled();
  expect(updates.shownFor(entry.manifest.id)).toMatchObject({ queued: true });

  entry.off = false;
  updates.arrive(entry);
  await vi.advanceTimersByTimeAsync(50);
  expect(begin).toHaveBeenCalledOnce();
  expect(launch).toHaveBeenCalledExactlyOnceWith(entry, true);
});

it("logs a failed write after the manager grants the slot and retries", async () => {
  const { db, begin, launch, log, updates, arrive } = setup();
  const entry = arrive();
  vi.spyOn(db, "transaction").mockImplementationOnce(() => {
    throw new Error("disk write failed");
  });

  await vi.advanceTimersByTimeAsync(50);
  expect(begin).toHaveBeenCalledOnce();
  expect(updates.shownFor(entry.manifest.id)).toMatchObject({ queued: true });
  expect(launch).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledWith(
    "apps: sanctum.example couldn't begin its update (Error: disk write failed)",
  );

  await vi.advanceTimersByTimeAsync(100);
  expect(launch).toHaveBeenCalledExactlyOnceWith(entry, true);
  expect(updates.shownFor(entry.manifest.id)).toEqual({
    stage: "updating",
    from: "1.0.0",
    to: "2.0.0",
  });
});
