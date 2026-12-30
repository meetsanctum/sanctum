import { sql } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { ManagerRefusal } from "../src/manager.js";
import { useCleanUps } from "./app-apart-support.js";
import { id, version, type Seen } from "./app-update-fixtures.js";
import {
  committedOf,
  rowOf,
  running,
  versions,
  versionEntries,
} from "./app-update-support.js";
import { fixtureApps } from "./support.js";

useCleanUps();

describe("updates without data copies", () => {
  it("starts a new build on its data as it is under a manager that keeps no copies", async () => {
    const home = await versions();
    home.manager.beginAppUpdate = async () => {
      throw new ManagerRefusal("no copies", 409, "no_copies");
    };
    await running(await home.coreWith(version("1.0.0")), id);
    const seen: Seen = [];

    const core = await home.coreWith(version("1.0.0", { seen }), {
      folder: "1.0.0+rebuilt",
    });
    await running(core, id);

    expect(seen).toEqual([{ reason: "updated", from: "1.0.0" }]);
    expect(rowOf(core)).toBeUndefined();
    expect(committedOf(core)?.folder).toBe("1.0.0+rebuilt");
    expect(versionEntries(core)).toMatchObject([
      { action: "version.update", outcome: "ok" },
    ]);
    // It is any app from then on, and starts as one.
    seen.length = 0;
    const again = await home.coreWith(version("1.0.0", { seen }), {
      folder: "1.0.0+rebuilt",
    });
    await running(again, id);
    expect(seen).toEqual([{ reason: "started" }]);
  });

  it("starts after the previous package has been removed", async () => {
    const home = await versions();
    const begin = vi.fn(async () => {
      throw new ManagerRefusal("no copies", 409, "no_copies");
    });
    home.manager.beginAppUpdate = begin;
    await running(await home.coreWith(version("1.0.0")), id);
    home.removePackage("1.0.0+test");
    const seen: Seen = [];

    const core = await home.coreWith(version("2.0.0", { seen }));
    await running(core, id);

    expect(begin).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([{ reason: "updated", from: "1.0.0" }]);
    expect(committedOf(core)?.version).toBe("2.0.0");
    expect(rowOf(core)).toBeUndefined();
  });

  it("keeps a first move waiting until its existing database can be imported", async () => {
    const home = await versions();
    const before = await home.ranInTheCore(version("1.0.0"));
    const refused = vi.fn(async () => {
      throw new ManagerRefusal("no copies", 409, "no_copies");
    });
    home.manager.beginAppUpdate = refused;
    home.containers.length = 0;
    const seen: Seen = [];

    const core = await home.coreWith(version("2.0.0", { seen }));
    await vi.waitFor(() => expect(refused).toHaveBeenCalled());
    await vi.waitFor(() =>
      expect(refused.mock.calls.length).toBeGreaterThan(1),
    );

    expect(rowOf(core)).toMatchObject({ status: "waiting", fromFolder: "" });
    expect(committedOf(core)?.version).toBe("1.0.0");
    expect(home.containers).toEqual([]);
    expect(seen).toEqual([]);
    expect(
      await readFile(join(before.dataDir, "apps", `${id}.db`), "utf8"),
    ).toBe("as it was");
  });

  it("resumes the new build and its data after a start is interrupted before commit", async () => {
    // Its table comes with a migration: an app may not make one itself.
    const home = await versions({
      migrationsFolder: join(fixtureApps, "notes", "migrations"),
    });
    const begin = vi.fn(async () => {
      throw new ManagerRefusal("no copies", 409, "no_copies");
    });
    home.manager.beginAppUpdate = begin;
    await running(await home.coreWith(version("1.0.0")), id);
    let hold = true;
    let wrote = false;
    const seen: Seen = [];
    const data: unknown[] = [];
    const two = version("2.0.0", {
      seen,
      start: async (ctx) => {
        if (hold) {
          await ctx.storage.db.run(
            sql`INSERT INTO notes (text) VALUES ('from the new build')`,
          );
          wrote = true;
          await new Promise(() => undefined);
        } else {
          data.push(await ctx.storage.db.all(sql`SELECT text FROM notes`));
        }
      },
    });
    const core = await home.coreWith(two);
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    await vi.waitFor(() => expect(rowOf(core)).toBeUndefined());
    await vi.waitFor(() => expect(wrote).toBe(true));
    expect(committedOf(core)?.version).toBe("1.0.0");
    await home.powerCut(core);
    hold = false;
    seen.length = 0;
    home.calls.length = 0;

    const again = await home.coreWith(two);
    await running(again, id);

    expect(seen).toEqual([{ reason: "updated", from: "1.0.0" }]);
    expect(data).toEqual([[["from the new build"]]]);
    expect(begin).toHaveBeenCalledTimes(2);
    expect(home.calls.filter((call) => /BEGIN|COMMIT|UNDO/.test(call))).toEqual(
      [],
    );
    expect(rowOf(again)).toBeUndefined();
    expect(committedOf(again)).toMatchObject({
      version: "2.0.0",
      folder: "2.0.0+test",
    });
  });
});
