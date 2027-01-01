// The manager, the core, the programs apps run in and the apps, all as built,
// make a home without containers. Build the programs (`cargo build -p
// sanctum-manager -p sanctum-box`), the core and the catalog's apps first, then
// run `node --test crates/manager/tests/home/*.test.mjs`.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  furnish,
  isWindows,
  left,
  lights,
  moods,
  startHome,
  until,
} from "./home.mjs";

// However it ends, `startHome` ends every program it started.
const limit = { timeout: 180_000 };

test("a home works, and comes back whatever ends", limit, async (t) => {
  const home = await startHome(t);
  await home.claim();
  const preinstalled = [moods, "sanctum.natural-light", "sanctum.weather"];
  for (const id of preinstalled) await home.stands(id, "running");
  const added = [
    "sanctum.apple-home-devices",
    "sanctum.energy",
    "sanctum.esphome",
    "sanctum.shelly",
  ];
  const press = await furnish(home);
  for (const id of added) await home.add(id);

  await t.test("a mood switches the lights", async () => {
    await press();
    await press();
  });

  await t.test("an app's pages come from the core", async () => {
    const { ticket } = await home.post("/api/pages/ticket", {});
    for (const app of [moods, "sanctum.weather"]) {
      const { digest } = await home.get(`/api/pages/apps/${app}`);
      const page = await home.get(`/pages/${ticket}/apps/${app}/${digest}/`);
      assert.match(page, /<script type="importmap"/);
      const code = await home.get(
        `/pages/${ticket}/apps/${app}/${digest}/index.js`,
      );
      assert.ok(code.length > 1_000);
    }
  });

  await t.test("one is turned off and on, and removed and added", async () => {
    await home.ends(lights, () =>
      home.post(`/api/apps/${lights}/off`, { off: true }),
    );
    await home.post(`/api/apps/${lights}/off`, { off: false });
    await home.stands(lights, "running");

    await home.ends("sanctum.energy", () =>
      home.post("/api/apps/sanctum.energy/remove", {}),
    );
    assert.equal(await home.app("sanctum.energy"), undefined);
    await home.add("sanctum.energy");
  });

  await t.test("an app that fails comes back, and it counts", async () => {
    // The core waits longer after each failure, half a minute after a third.
    for (const [how, last] of [
      ["throw", "crashed"],
      ["fill", "out_of_memory"],
    ]) {
      const run = await home.lightsRun();
      const { recent } = await home.failures(lights);
      const { boxes } = await home.programs();
      await home.act(lights, "example.fail", { how });
      await home.lightsRun(run);
      assert.deepEqual(await home.failures(lights), {
        recent: recent + 1,
        last,
      });
      assert.deepEqual((await home.programs()).boxes, boxes, how);
    }
    await press();
  });

  await t.test(
    "a box program that is killed comes back, its apps blameless",
    async () => {
      const run = await home.lightsRun();
      const failures = await home.failures(lights);
      const { boxes } = await home.programs();
      assert.equal(boxes.length, 2);
      for (const { pid } of boxes) process.kill(pid, "SIGKILL");
      await home.lightsRun(run);
      for (const { id } of await home.apps()) {
        await home.stands(id, "running");
      }
      assert.deepEqual(await home.failures(lights), failures);
      assert.equal((await home.failures(moods)).recent, 0);
      await press();
    },
  );

  await t.test(
    "a core that is killed comes back to its running apps",
    async () => {
      const run = await home.lightsRun();
      const before = await home.programs();
      process.kill(before.core, "SIGKILL");
      await until("another core", async () => {
        const { core } = await home.programs();
        return core && core !== before.core;
      });
      await home.answers();
      assert.equal(await home.lightsRun(), run);
      assert.deepEqual((await home.programs()).boxes, before.boxes);
      await press();
    },
  );

  await t.test(
    "nothing outlives the manager, and all is there again",
    async () => {
      for (const end of ["kill", "stop"]) {
        const { manager, core, boxes } = await home.programs();
        const all = [manager, core, ...boxes.map(({ pid }) => pid)];
        assert.equal((await left(all)).length, 4);
        const code = await home[end]();
        if (end === "stop" && !isWindows) assert.equal(code, 0);
        await until(
          "its programs to end",
          async () => (await left(all)).length === 0,
        );
        await home.run();
        for (const id of [...preinstalled, ...added, lights]) {
          await home.stands(id, "running");
        }
        await press();
      }
    },
  );
});
