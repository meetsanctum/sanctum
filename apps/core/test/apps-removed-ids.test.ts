import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { createRemovedApps } from "../src/app-host/removed.js";
import { openCoreDatabase } from "../src/database.js";

// Which apps are removed, which Devices asks on every device it reads to
// hide their drivers' devices: kept between reads, and right after a removal
// is recorded, forgotten, or forgotten in a transaction that rolls back.

async function removedApps() {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-removed-ids-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const database = openCoreDatabase(folder);
  onTestFinished(database.close);
  const removed = createRemovedApps(database.db);
  return { db: database.db, removed };
}

const rolledBack = new Error("rolled back");

describe("the removed apps' ids", () => {
  it("follow a removal recorded and forgotten", async () => {
    const { db, removed } = await removedApps();
    expect([...removed.ids()]).toEqual([]);

    removed.record("sanctum.example", {}, { version: "1.0.0" });
    expect([...removed.ids()]).toEqual(["sanctum.example"]);

    db.transaction(() => removed.forget("sanctum.example"));
    expect([...removed.ids()]).toEqual([]);
  });

  it("are read again once a transaction that forgot one rolls back", async () => {
    const { db, removed } = await removedApps();
    removed.record("sanctum.example", {}, { version: "1.0.0" });
    expect([...removed.ids()]).toEqual(["sanctum.example"]);

    expect(() =>
      db.transaction(() => {
        removed.forget("sanctum.example");
        // What the transaction sees isn't kept past it.
        expect([...removed.ids()]).toEqual([]);
        throw rolledBack;
      }),
    ).toThrow(rolledBack);

    expect([...removed.ids()]).toEqual(["sanctum.example"]);
  });

  it("are kept between reads", async () => {
    const { removed } = await removedApps();
    removed.record("sanctum.example", {}, { version: "1.0.0" });

    expect(removed.ids()).toBe(removed.ids());
  });
});
