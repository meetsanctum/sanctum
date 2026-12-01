import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { AppRefusal } from "../src/apps/refusal.js";
import { app, dataDir, request, setup } from "./app-updates-support.js";

describe("going back from an update", () => {
  const back = {
    id: "update-2",
    from: request.to,
    to: request.from,
    file: "app.db",
    restores: "update-1",
  };
  const copies = () => join(dataDir, "app-copies", app);
  // An update that committed, its copy kept.
  const committed = async (options: Parameters<typeof setup>[0] = {}) => {
    const parts = setup(options);
    const started = await parts.start();
    await mkdir(copies(), { recursive: true });
    await writeFile(join(copies(), "update-1.db"), "as it was on 1.0.0");
    await started.updates.begin(app, request);
    await started.updates.commit(app, request.id);
    parts.said.length = 0;
    return { ...parts, ...started };
  };

  it("keeps the version before an update with its copy, safe from staging", async () => {
    const { updates } = await committed();

    expect(await updates.kept(app)).toMatchObject({
      id: "update-1",
      from: request.from,
      at: expect.any(String),
    });
    expect(updates.foldersInUse()).toContainEqual({
      app,
      folder: request.from.folder,
    });
  });

  it("isn't there without its copy or its package", async () => {
    const options = { hasPackage: async () => true };
    const { updates } = await committed(options);
    options.hasPackage = async () => false;
    expect(await updates.kept(app)).toBeNull();

    options.hasPackage = async () => true;
    await rm(join(copies(), "update-1.db"));
    expect(await updates.kept(app)).toBeNull();
  });

  it("isn't there after an update that had no database to copy", async () => {
    const { start } = setup({
      run: async () => {
        throw new AppRefusal("Not found", 404);
      },
    });
    const { updates } = await start();
    await updates.begin(app, request);

    await updates.commit(app, request.id);

    expect(await updates.kept(app)).toBeNull();
  });

  it("survives a manager starting again", async () => {
    const { start } = await committed();

    const { updates } = await start();

    expect(await updates.kept(app)).toMatchObject({ id: "update-1" });
  });

  it("copies what it's leaving, then puts the kept copy in place", async () => {
    const { operations, said, updates } = await committed();

    const entry = await updates.begin(app, back);

    expect(entry).toMatchObject({ status: "ready", copied: true });
    expect(said).toEqual([
      "stop test.app",
      "copy app.db update-2.db",
      "stop test.app",
      "restore app.db update-1.db",
    ]);
    expect(await operations.current()).toMatchObject({ app, to: "1.0.0" });
  });

  it("refuses a copy it doesn't keep, before stopping anything", async () => {
    const { said, updates } = await committed();

    expect(() => updates.begin(app, { ...back, restores: "update-0" })).toThrow(
      "no such copy",
    );

    expect(said).toEqual([]);
  });

  it("doesn't copy again after a crash once the kept copy may be in place", async () => {
    const { start, said } = await committed();
    const saved = JSON.parse(
      await readFile(join(dataDir, "app-updates.json"), "utf8"),
    ) as object;
    await writeFile(
      join(dataDir, "app-updates.json"),
      JSON.stringify({
        ...saved,
        updates: {
          [app]: {
            ...back,
            status: "placing",
            copied: true,
            startedAt: new Date().toISOString(),
          },
        },
      }),
    );
    const { updates } = await start();

    await updates.begin(app, back);

    expect(said).toEqual(["stop test.app", "restore app.db update-1.db"]);
  });

  it("leaves it in the journal to undo if the kept copy won't go in place", async () => {
    let failing = true;
    const { operations, said, updates } = await committed({
      run: async ({ operation, name }) => {
        if (operation === "restore" && name === "update-1.db" && failing) {
          throw new AppRefusal("Could not restore", 500);
        }
      },
    });

    await expect(updates.begin(app, back)).rejects.toThrow("Could not restore");

    expect(updates.list()[app]?.status).toBe("placing");
    expect(await operations.current()).toMatchObject({ app });
    failing = false;
    said.length = 0;
    await updates.undo(app, back.id);
    expect(said).toEqual(["stop test.app", "restore app.db update-2.db"]);
    expect(await updates.kept(app)).toMatchObject({ id: "update-1" });
    expect(await operations.current()).toBeNull();
  });

  it("undone, keeps the copy it came for and removes the one it made", async () => {
    const { updates } = await committed();
    await updates.begin(app, back);
    await writeFile(join(copies(), "update-2.db"), "as it was on 2.0.0");

    await updates.undo(app, back.id);

    expect(await readdir(copies())).toEqual(["update-1.db"]);
    expect(await updates.kept(app)).toMatchObject({ id: "update-1" });
  });

  it("once committed, leaves nothing to go back to, and no copies", async () => {
    const { operations, updates } = await committed();
    await updates.begin(app, back);
    await writeFile(join(copies(), "update-2.db"), "as it was on 2.0.0");

    await updates.commit(app, back.id);

    expect(await readdir(copies())).toEqual([]);
    expect(await updates.kept(app)).toBeNull();
    expect(updates.foldersInUse()).toEqual([
      { app, folder: request.from.folder },
    ]);
    expect(await operations.current()).toBeNull();
  });
});
