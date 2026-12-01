import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppRefusal } from "../src/apps/refusal.js";
import { OperationConflictError } from "../src/operations.js";
import { app, dataDir, request, setup } from "./app-updates-support.js";

// The manager's journal of an app's update: stopping it, copying its database,
// putting that back, and holding the slot throughout.

describe("beginning an app's update", () => {
  it("takes the slot, stops the app, then copies its database", async () => {
    const { said, start } = setup();
    const { operations, updates } = await start();

    const entry = await updates.begin(app, request);

    expect(entry).toMatchObject({ status: "ready", copied: true });
    expect(said).toEqual(["stop test.app", "copy app.db update-1.db"]);
    expect(await operations.current()).toEqual({
      kind: "app-update",
      app,
      to: "2.0.0",
    });
  });

  it("copies nothing for an app with no data yet, and has nothing to put back", async () => {
    const { said, start } = setup({ hasImage: false });
    const { updates } = await start();

    expect(await updates.begin(app, request)).toMatchObject({ copied: false });
    await updates.undo(app, request.id);

    expect(said).toEqual(["stop test.app", "stop test.app"]);
  });

  it("has nothing to copy for an image with no database yet", async () => {
    const { start } = setup({
      run: async () => {
        throw new AppRefusal("No such file", 404);
      },
    });
    const { updates } = await start();

    expect(await updates.begin(app, request)).toMatchObject({
      status: "ready",
      copied: false,
    });
  });

  it("is refused while another operation holds the slot, touching nothing", async () => {
    const { said, start } = setup();
    const { operations, updates } = await start();
    operations.heldBy(() => ({ kind: "core-update", version: "dev-2" }));

    await expect(updates.begin(app, request)).rejects.toThrow(
      OperationConflictError,
    );

    expect(said).toEqual([]);
    expect(updates.list()).toEqual({});
  });

  it("lets only one app at a time go", async () => {
    const { start } = setup();
    const { updates } = await start();
    await updates.begin(app, request);

    await expect(
      updates.begin("test.other", { ...request, id: "update-2" }),
    ).rejects.toThrow("test.app is moving to another version");
  });

  it("takes a fresh copy after a queued cancellation", async () => {
    const { said, start } = setup();
    const { updates } = await start();

    const first = updates.begin(app, request);
    const cancel = updates.undo(app, request.id);
    const again = updates.begin(app, request);
    await Promise.all([first, cancel, again]);

    expect(updates.list()[app]).toMatchObject({
      status: "ready",
      copied: true,
    });
    expect(said).toEqual([
      "stop test.app",
      "copy app.db update-1.db",
      "stop test.app",
      "restore app.db update-1.db",
      "stop test.app",
      "copy app.db update-1.db",
    ]);
  });

  it("frees the slot if the copy fails, as nothing has changed", async () => {
    const { start } = setup({
      run: async () => {
        throw new AppRefusal("The disk is full", 500);
      },
    });
    const { operations, updates } = await start();

    await expect(updates.begin(app, request)).rejects.toThrow(
      "The disk is full",
    );

    expect(await operations.current()).toBeNull();
    expect(updates.list()).toEqual({});
  });

  it("leaves no copy behind if it gives up after making one", async () => {
    const copies = join(dataDir, "app-copies", app);
    const { start } = setup({
      run: async () => {
        await mkdir(copies, { recursive: true });
        await writeFile(join(copies, "update-1.db"), "whole");
        throw new AppRefusal("Could not copy in time", 500);
      },
    });
    const { updates } = await start();

    await expect(updates.begin(app, request)).rejects.toThrow("in time");

    expect(await readdir(copies)).toEqual([]);
  });

  it("answers as it stands when asked again, copying once", async () => {
    const { said, start } = setup();
    const { updates } = await start();
    await updates.begin(app, request);

    expect(await updates.begin(app, request)).toMatchObject({
      status: "ready",
    });

    expect(said).toEqual(["stop test.app", "copy app.db update-1.db"]);
  });

  it("carries on after a crash part way through its copy", async () => {
    const started = new Date().toISOString();
    await writeFile(
      join(dataDir, "app-updates.json"),
      JSON.stringify({
        updates: {
          [app]: {
            ...request,
            status: "copying",
            copied: false,
            startedAt: started,
          },
        },
      }),
    );
    const { said, start } = setup();
    const { operations, updates } = await start();
    // A manager that starts finds it holding the slot.
    expect(await operations.current()).toMatchObject({ app });

    const entry = await updates.begin(app, request);

    expect(entry).toMatchObject({
      status: "ready",
      copied: true,
      startedAt: started,
    });
    expect(said).toEqual(["stop test.app", "copy app.db update-1.db"]);
  });

  it("refuses another update while one for that app is settling", async () => {
    const { start } = setup();
    const { updates } = await start();
    await updates.begin(app, request);

    expect(() => updates.begin(app, { ...request, id: "update-2" })).toThrow(
      "still settling",
    );
  });
});

describe("committing an app's update", () => {
  it("frees the slot, and asked again does nothing", async () => {
    const { start } = setup();
    const { operations, updates } = await start();
    await updates.begin(app, request);

    await updates.commit(app, request.id);
    await updates.commit(app, request.id);

    expect(await operations.current()).toBeNull();
    expect(updates.list()).toEqual({});
  });

  it("keeps this update's copy and removes older ones", async () => {
    const { start } = setup();
    const { updates } = await start();
    const copies = join(dataDir, "app-copies", app);
    await mkdir(copies, { recursive: true });
    await writeFile(join(copies, "update-0.db"), "older");
    await writeFile(join(copies, "update-1.db"), "this one");
    await updates.begin(app, request);

    await updates.commit(app, request.id);

    expect(await readdir(copies)).toEqual(["update-1.db"]);
  });

  it("ignores another update's id", async () => {
    const { operations, updates } = await setup().start();
    await updates.begin(app, request);

    await updates.commit(app, "update-0");

    expect(await operations.current()).toMatchObject({ app });
  });
});

describe("undoing an app's update", () => {
  it("refuses a begin that waited for a failed undo", async () => {
    const { updates } = await setup({
      run: async ({ operation }) => {
        if (operation === "restore") throw new Error("Could not restore");
      },
    }).start();
    await updates.begin(app, request);

    const undo = updates.undo(app, request.id);
    const begin = updates.begin(app, request);

    await Promise.all([
      expect(undo).rejects.toThrow("Could not restore"),
      expect(begin).rejects.toMatchObject({
        status: 409,
        message: `${app}'s update is being undone`,
      }),
    ]);
  });

  it("keeps its journal if the data image cannot be found for a restore", async () => {
    const options = { hasImage: true };
    const { operations, updates } = await setup(options).start();
    await updates.begin(app, request);
    options.hasImage = false;

    await expect(updates.undo(app, request.id)).rejects.toThrow();

    expect(updates.list()[app]?.status).toBe("undoing");
    expect(await operations.current()).toMatchObject({ app });
    options.hasImage = true;
    await updates.undo(app, request.id);
    expect(await operations.current()).toBeNull();
  });

  it("stops what runs, puts the copy back, then frees the slot", async () => {
    const { said, start } = setup();
    const { operations, updates } = await start();
    await updates.begin(app, request);
    said.length = 0;

    await updates.undo(app, request.id);

    expect(said).toEqual(["stop test.app", "restore app.db update-1.db"]);
    expect(await operations.current()).toBeNull();
  });

  it("is never done twice, since the old version may have started by then", async () => {
    const { said, start } = setup();
    const { updates } = await start();
    await updates.begin(app, request);
    await updates.undo(app, request.id);
    said.length = 0;

    await updates.undo(app, request.id);

    expect(said).toEqual([]);
  });

  it("holds the slot until the copy is back, and tries again if it can't", async () => {
    let failing = true;
    const { start } = setup({
      run: async ({ operation }) => {
        if (operation === "restore" && failing) throw new Error("Busy");
      },
    });
    const { operations, updates } = await start();
    await updates.begin(app, request);

    await expect(updates.undo(app, request.id)).rejects.toThrow("Busy");
    expect(await operations.current()).toMatchObject({ app });
    expect(updates.list()[app]?.status).toBe("undoing");

    failing = false;
    await updates.undo(app, request.id);

    expect(await operations.current()).toBeNull();
  });

  it("removes its copy once the data is back, keeping the one before it", async () => {
    let failing = true;
    const { start } = setup({
      run: async ({ operation }) => {
        if (operation === "restore" && failing) throw new Error("Busy");
      },
    });
    const { updates } = await start();
    const copies = join(dataDir, "app-copies", app);
    await mkdir(copies, { recursive: true });
    await writeFile(join(copies, "update-0.db"), "from the last commit");
    await writeFile(join(copies, "update-1.db"), "this one");
    await updates.begin(app, request);

    await expect(updates.undo(app, request.id)).rejects.toThrow("Busy");
    expect((await readdir(copies)).sort()).toEqual([
      "update-0.db",
      "update-1.db",
    ]);

    failing = false;
    await updates.undo(app, request.id);

    expect(await readdir(copies)).toEqual(["update-0.db"]);
  });
});

describe("an app's first move", () => {
  const move = {
    id: "update-1",
    from: { version: "1.0.0" },
    to: { version: "1.0.0", folder: "1.0.0+bbb" },
    file: "app.db",
    moves: "test.app.db",
  };

  it("takes in its file from the core's data, copying nothing of its own", async () => {
    const { said, start } = setup();
    const { operations, updates } = await start();

    const entry = await updates.begin(app, move);

    expect(entry).toMatchObject({ status: "ready", copied: false });
    expect(said).toEqual(["stop test.app", "adopt app.db test.app.db"]);
    expect(await operations.current()).toBeNull();
  });

  it("holds the slot while it takes its file in, and gives it up once that's done", async () => {
    let takeIn: (() => void) | undefined;
    const { start } = setup({
      run: (each) =>
        each.operation === "adopt"
          ? new Promise<void>((done) => {
              takeIn = done;
            })
          : Promise.resolve(),
    });
    const { operations, updates } = await start();

    const begun = updates.begin(app, move);
    await vi.waitFor(() => expect(takeIn).toBeDefined());
    expect(await operations.current()).toMatchObject({ app });
    takeIn!();
    await begun;

    // Whether its start works or not, nothing would need undoing, so another
    // app's update goes while it starts.
    await expect(
      updates.begin("test.other", { ...request, id: "update-2" }),
    ).resolves.toMatchObject({ status: "ready" });
  });

  it("makes its image for that, as it hasn't run apart before", async () => {
    const { said, start } = setup({ hasImage: false });
    const { updates } = await start();

    await updates.begin(app, move);

    expect(said).toContain("adopt app.db test.app.db");
  });

  it("is fine with no file to take in, as an app with no database has none", async () => {
    const { start } = setup({
      run: async () => {
        throw new AppRefusal("Not found", 404);
      },
    });
    const { updates } = await start();

    await expect(updates.begin(app, move)).resolves.toMatchObject({
      status: "ready",
    });
  });

  it("frees the slot if it can't, as its file is as it was", async () => {
    const { start } = setup({
      run: async () => {
        throw new AppRefusal("The disk is full", 500);
      },
    });
    const { operations, updates } = await start();

    await expect(updates.begin(app, move)).rejects.toThrow("The disk is full");

    expect(updates.list()).toEqual({});
    expect(await operations.current()).toBeNull();
  });

  it("takes it in again after a crash part way", async () => {
    const { said, start } = setup();
    await writeFile(
      join(dataDir, "app-updates.json"),
      JSON.stringify({
        updates: {
          [app]: {
            ...move,
            status: "copying",
            copied: false,
            startedAt: new Date().toISOString(),
          },
        },
        running: {},
      }),
    );
    const { updates } = await start();

    await updates.begin(app, move);

    expect(said).toEqual(["stop test.app", "adopt app.db test.app.db"]);
  });

  it("once committed, keeps the version it's on and nothing to go back to", async () => {
    const { operations, updates } = await (async () => {
      const { start } = setup();
      return start();
    })();
    await updates.begin(app, move);

    await updates.commit(app, move.id);

    expect(updates.foldersInUse()).toEqual([{ app, folder: move.to.folder }]);
    expect(await updates.kept(app)).toBeNull();
    expect(await operations.current()).toBeNull();
  });

  it("undone, stops what runs and puts nothing back", async () => {
    const { said, start } = setup();
    const { operations, updates } = await start();
    await updates.begin(app, move);
    said.length = 0;

    await updates.undo(app, move.id);

    expect(said).toEqual(["stop test.app"]);
    expect(updates.foldersInUse()).toEqual([]);
    expect(await operations.current()).toBeNull();
  });
});

describe("a step that takes too long", () => {
  afterEach(() => vi.useRealTimers());
  const minutes = (count: number) => count * 60_000;

  it("sets the update aside: the slot frees, and its journal and copy stay", async () => {
    const { operations, updates } = await setup().start();
    await updates.begin(app, request);
    expect(await operations.current()).toMatchObject({ app });

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + minutes(9) });
    expect(await operations.current()).toMatchObject({ app });
    vi.setSystemTime(Date.now() + minutes(2));

    expect(await operations.current()).toBeNull();
    expect(updates.list()[app]?.status).toBe("ready");
  });

  it("lets another operation go, and the update still be settled after", async () => {
    const { said, start } = setup();
    const { operations, updates } = await start();
    await updates.begin(app, request);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + minutes(11) });

    await updates.begin("test.other", { ...request, id: "update-2" });
    expect(await operations.current()).toMatchObject({ app: "test.other" });
    said.length = 0;

    await expect(updates.undo(app, request.id)).rejects.toThrow(
      OperationConflictError,
    );
    expect(said).toEqual([]);
    await updates.commit("test.other", "update-2");
    await updates.undo(app, request.id);

    expect(said).toEqual(["stop test.app", "restore app.db update-1.db"]);
    expect(updates.list()[app]).toBeUndefined();
  });

  it("waits for a core update before restoring a set-aside app", async () => {
    const { said, start } = setup();
    const { operations, updates } = await start();
    await updates.begin(app, request);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + minutes(11) });
    operations.heldBy(() => ({ kind: "core-update", version: "dev-2" }));
    said.length = 0;

    await expect(updates.undo(app, request.id)).rejects.toThrow(
      OperationConflictError,
    );
    expect(said).toEqual([]);
    expect(updates.list()[app]?.status).toBe("ready");
  });

  it("doesn't renew the limit when the same restore step is retried", async () => {
    const { operations, updates } = await setup({
      run: async ({ operation }) => {
        if (operation === "restore") throw new Error("Busy");
      },
    }).start();
    await updates.begin(app, request);
    await expect(updates.undo(app, request.id)).rejects.toThrow("Busy");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + minutes(9) });
    await expect(updates.undo(app, request.id)).rejects.toThrow("Busy");
    vi.setSystemTime(Date.now() + minutes(2));

    expect(await operations.current()).toBeNull();
    expect(updates.list()[app]?.status).toBe("undoing");
  });

  it("holds the slot again for a new step", async () => {
    let finish!: () => void;
    const restoring = new Promise<void>((done) => {
      finish = done;
    });
    const { operations, updates } = await setup({
      run: async ({ operation }) => {
        if (operation === "restore") await restoring;
      },
    }).start();
    await updates.begin(app, request);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + minutes(11) });
    expect(await operations.current()).toBeNull();

    const undoing = updates.undo(app, request.id);
    await vi.waitFor(() => expect(updates.list()[app]?.status).toBe("undoing"));

    expect(await operations.current()).toMatchObject({ app });
    finish();
    await undoing;
    expect(await operations.current()).toBeNull();
  });
});

describe("what staging must keep", () => {
  it("keeps both versions during an update", async () => {
    const { updates } = await setup().start();
    await updates.begin(app, request);

    expect(updates.foldersInUse()).toEqual([
      { app, folder: request.from.folder },
      { app, folder: request.to.folder },
    ]);
  });

  it("keeps the version it committed, and the one before for going back", async () => {
    const { updates } = await setup().start();
    await updates.begin(app, request);
    await updates.commit(app, request.id);

    expect(updates.foldersInUse()).toEqual([
      { app, folder: request.to.folder },
      { app, folder: request.from.folder },
    ]);
  });

  it("keeps the version it went back to, across a restart", async () => {
    const { start } = setup();
    const { updates } = await start();
    await updates.begin(app, request);
    await updates.undo(app, request.id);

    const { updates: restarted } = await start();

    expect(restarted.foldersInUse()).toEqual([
      { app, folder: request.from.folder },
    ]);
  });
});

describe("deleting a removed app's data", () => {
  it("takes its image, its copies and what Go back kept, and forgets its versions", async () => {
    const { start, said } = setup();
    const { operations, updates } = await start();
    await updates.begin(app, request);
    await updates.commit(app, request.id);
    const copies = join(dataDir, "app-copies", app);

    await updates.deleteData(app);

    expect(said).toContain(`remove image ${app}`);
    expect(await readdir(copies).catch(() => "gone")).toBe("gone");
    expect(await updates.kept(app)).toBeNull();
    expect(updates.foldersInUse()).toEqual([]);
    expect(await operations.current()).toBeNull();
    // It stays forgotten across a restart.
    const { updates: restarted } = await start();
    expect(restarted.foldersInUse()).toEqual([]);
  });

  it("is refused while an update of it is under way", async () => {
    const { updates } = await setup().start();
    await updates.begin(app, request);

    await expect(updates.deleteData(app)).rejects.toThrow(
      /is moving to another version/,
    );
  });
});
