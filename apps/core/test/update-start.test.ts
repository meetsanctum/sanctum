import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { appUpdates } from "../src/app-host/schema.js";
import { ManagerRefusal } from "../src/manager.js";
import { deferredResult } from "./support.js";
import type { ApartPackage } from "../src/app-host/loader.js";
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

  const { manager, updates: held } = fakeManager();
  const undo = vi.spyOn(manager, "undoAppUpdate");
  const begin = vi.spyOn(manager, "beginAppUpdate");
  const versions = createAppVersions(db);
  const log = vi.fn();
  const launch = vi.fn();
  const loadPackage = vi.fn<
    (appId: string, folder: string) => Promise<ApartPackage>
  >(async () => {
    throw new Error("No previous package");
  });
  function openUpdates() {
    const updates = createAppUpdates({
      db,
      dataDir,
      manager,
      versions,
      settings: createAppSettings(db),
      log,
      now: () => new Date(),
      loadPackage,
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
    return updates;
  }
  const updates = openUpdates();

  function arrive(id = "sanctum.example", folder?: string) {
    versions.started({ ...manifest, id }, { folder });
    const entry = {
      manifest: { ...manifest, id, version: "2.0.0" },
      apartIn: "2.0.0+test",
    } as unknown as InstalledApp;
    updates.arrive(entry);
    return entry;
  }

  return {
    db,
    begin,
    undo,
    held,
    launch,
    log,
    updates,
    arrive,
    openUpdates,
    loadPackage,
  };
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

it("gives the app holding a recovered slot the first turn", async () => {
  const { db, begin, held, openUpdates, updates, arrive } = setup();
  const first = arrive("sanctum.example.first");
  const second = arrive("sanctum.example.second");
  const row = db
    .select()
    .from(appUpdates)
    .all()
    .find(({ appId }) => appId === second.manifest.id)!;
  updates.close();
  held.set(row.appId, { id: row.id });
  const recovered = openUpdates();
  await recovered.recover();
  recovered.arrive(first);
  recovered.arrive(second);

  await vi.advanceTimersByTimeAsync(50);
  expect(begin.mock.calls.map(([id]) => id)).toEqual([
    second.manifest.id,
    first.manifest.id,
  ]);
});

it("returns a grant after the core cannot record it and the app is turned off", async () => {
  const { db, begin, undo, held, launch, updates, arrive } = setup();
  const first = arrive("sanctum.example.first");
  const second = arrive("sanctum.example.second");
  vi.spyOn(db, "transaction").mockImplementationOnce(() => {
    throw new Error("disk write failed");
  });
  await vi.advanceTimersByTimeAsync(50);
  expect(held.has(first.manifest.id)).toBe(true);
  expect(begin).toHaveBeenCalledOnce();
  first.off = true;

  await vi.advanceTimersByTimeAsync(100);
  expect(undo).toHaveBeenCalledExactlyOnceWith(
    first.manifest.id,
    expect.any(String),
  );
  expect(held.has(first.manifest.id)).toBe(false);
  expect(updates.shownFor(first.manifest.id)).toMatchObject({ queued: true });
  expect(launch).toHaveBeenCalledExactlyOnceWith(second, true);
});

it("returns a grant after the manager's answer is lost and the app is turned off", async () => {
  const { begin, undo, held, launch, arrive } = setup();
  const entry = arrive();
  begin.mockImplementationOnce(async (app, request) => {
    held.set(app, request);
    throw new Error("The manager did not answer");
  });
  await vi.advanceTimersByTimeAsync(50);
  entry.off = true;

  await vi.advanceTimersByTimeAsync(100);
  expect(undo).toHaveBeenCalledExactlyOnceWith(
    entry.manifest.id,
    expect.any(String),
  );
  expect(launch).not.toHaveBeenCalled();
});

it("waits for cancellation to finish before asking for a fresh copy", async () => {
  const { begin, undo, launch, updates, arrive } = setup();
  const entry = arrive();
  const copied = deferredResult<void>();
  const restored = deferredResult<void>();
  begin.mockReturnValueOnce(copied.promise);
  undo.mockReturnValueOnce(restored.promise);

  await vi.advanceTimersByTimeAsync(50);
  entry.off = true;
  copied.resolve(undefined);
  await vi.advanceTimersByTimeAsync(0);
  expect(undo).toHaveBeenCalledOnce();

  entry.off = false;
  updates.arrive(entry);
  await vi.advanceTimersByTimeAsync(100);
  expect(begin).toHaveBeenCalledOnce();
  expect(launch).not.toHaveBeenCalled();

  restored.resolve(undefined);
  await vi.advanceTimersByTimeAsync(101);
  expect(begin).toHaveBeenCalledTimes(2);
  expect(launch).toHaveBeenCalledExactlyOnceWith(entry, true);
});

it("finishes a recorded cancellation before starting an update on recovery", async () => {
  const { db, begin, undo, held, launch, openUpdates, updates, arrive } =
    setup();
  const entry = arrive();
  const copied = deferredResult<void>();
  begin.mockImplementationOnce(async (app, request) => {
    held.set(app, request);
    await copied.promise;
  });
  undo.mockRejectedValueOnce(new Error("The manager did not answer"));
  await vi.advanceTimersByTimeAsync(50);
  entry.off = true;
  copied.resolve(undefined);
  await vi.advanceTimersByTimeAsync(0);
  expect(db.select().from(appUpdates).get()?.status).toBe("canceling");

  updates.close();
  const recovered = openUpdates();
  await recovered.recover();
  expect(held.size).toBe(0);
  expect(db.select().from(appUpdates).get()?.status).toBe("waiting");
  entry.off = false;
  recovered.arrive(entry);
  await vi.advanceTimersByTimeAsync(50);
  expect(launch).toHaveBeenCalledExactlyOnceWith(entry, true);
});

it("moves past an app-specific conflict while retrying a busy slot", async () => {
  const { begin, launch, arrive } = setup();
  const first = arrive("sanctum.example.first");
  const second = arrive("sanctum.example.second");
  begin
    .mockRejectedValueOnce(
      new ManagerRefusal("The slot is taken", 409, "update_slot_busy"),
    )
    .mockRejectedValueOnce(
      new ManagerRefusal("The data image is unavailable", 409),
    );

  await vi.advanceTimersByTimeAsync(50);
  expect(begin.mock.calls.map(([id]) => id)).toEqual([first.manifest.id]);
  await vi.advanceTimersByTimeAsync(100);
  expect(begin.mock.calls.map(([id]) => id)).toEqual([
    first.manifest.id,
    first.manifest.id,
    second.manifest.id,
  ]);
  expect(launch).toHaveBeenCalledExactlyOnceWith(second, true);
});

it("starts without copies when the previous package is gone", async () => {
  const { db, begin, launch, updates, arrive, loadPackage } = setup();
  loadPackage.mockRejectedValue(
    Object.assign(new Error("Package is gone"), { code: "ENOENT" }),
  );
  begin.mockRejectedValue(new ManagerRefusal("No copies", 409, "no_copies"));
  const entry = arrive("sanctum.example", "1.0.0+test");

  await vi.advanceTimersByTimeAsync(50);

  expect(loadPackage).toHaveBeenCalledExactlyOnceWith(
    entry.manifest.id,
    "1.0.0+test",
  );
  expect(begin).toHaveBeenCalledOnce();
  expect(launch).toHaveBeenCalledExactlyOnceWith(entry, true);
  expect(db.select().from(appUpdates).all()).toEqual([]);
  expect(updates.startOf(entry).info).toEqual({
    reason: "updated",
    from: "1.0.0",
  });
});

it("retries other package read failures before asking to update", async () => {
  const { begin, launch, arrive, loadPackage } = setup();
  loadPackage.mockRejectedValue(
    Object.assign(new Error("Not readable"), { code: "EACCES" }),
  );
  arrive("sanctum.example", "1.0.0+test");

  await vi.advanceTimersByTimeAsync(150);

  expect(loadPackage.mock.calls.length).toBeGreaterThan(1);
  expect(begin).not.toHaveBeenCalled();
  expect(launch).not.toHaveBeenCalled();
});

it("keeps a first move waiting when the manager cannot import its database", async () => {
  const { db, begin, launch, arrive } = setup();
  begin.mockRejectedValue(new ManagerRefusal("No copies", 409, "no_copies"));
  arrive();

  await vi.advanceTimersByTimeAsync(150);

  expect(begin.mock.calls.length).toBeGreaterThan(1);
  expect(begin.mock.calls[0]?.[1]).toMatchObject({
    moves: "sanctum.example.db",
  });
  expect(db.select().from(appUpdates).get()?.status).toBe("waiting");
  expect(launch).not.toHaveBeenCalled();
});
