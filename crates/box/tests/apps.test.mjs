// Real bundles in the real engine: the app SDK's test app, and the apps the
// catalog builds for a box. A fake core is at the other end of each one's
// connection. Build the program, the test kit and the apps first, then run
// `node --test crates/box/tests/apps.test.mjs`.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { buildBox } from "../../../packages/app-sdk/dist/box-build.js";
import { answers } from "../../../packages/app-sdk/test/intl-cases.ts";
import { answers as nodeAnswers } from "../../../packages/app-sdk/test/node-cases.ts";
import { emptyHome } from "../../../packages/app-testkit/dist/box.js";
import { createCorePeer } from "../../../packages/app-testkit/dist/core-peer.js";
import { bundleTests } from "./app-tests/build.mjs";

const Database = createRequire(
  new URL("../../../packages/app-testkit/package.json", import.meta.url),
)("better-sqlite3");
const root = fileURLToPath(new URL("../../..", import.meta.url));
const program =
  process.env.SANCTUM_BOX ?? join(root, "target", "debug", "sanctum-box");
const testApp = join(root, "packages/app-testkit/test/box-app");

const databaseOf = (folder) => join(folder, "data", "app.db");

/** What a stopped app's database holds, as SQLite in Node reads it. */
function rowsIn(folder, sql) {
  const database = new Database(databaseOf(folder), { readonly: true });
  try {
    assert.equal(database.pragma("integrity_check", { simple: true }), "ok");
    return database.prepare(sql).all();
  } finally {
    database.close();
  }
}

/** An app's package with this bundle, and room for its database. */
async function install(t, { packageDir, bundle }) {
  const folder = await mkdtemp(join(tmpdir(), "box-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const manifest = join(folder, "sanctum-app.json");
  await mkdir(join(folder, "dist"));
  await copyFile(join(packageDir, "sanctum-app.json"), manifest);
  const migrations = join(packageDir, "migrations");
  if (existsSync(migrations)) {
    await cp(migrations, join(folder, "migrations"), { recursive: true });
  }
  await writeFile(join(folder, "dist/box.js"), bundle);
  return folder;
}

/**
 * Runs a package's bundle in a box of its own, until the test is over: a
 * package made for it, or one installed before, with the database it has.
 */
async function run(t, { calls = emptyHome(), ...app }) {
  const folder = app.folder ?? (await install(t, app));
  const manifest = join(folder, "sanctum-app.json");
  const socket = join(folder, `${randomUUID().slice(0, 8)}.sock`);
  const { id } = JSON.parse(await readFile(manifest, "utf8"));
  const core = await createCorePeer({ socket, calls });
  // A test out of time goes on by itself, its hooks run already: nothing
  // would end a box it started now.
  if (t.signal.aborted) {
    await core.close();
    throw t.signal.reason;
  }

  const child = spawn(program, { stdio: ["pipe", "pipe", "inherit"] });
  const logs = [];
  let end;
  const ended = new Promise((done) => (end = done));
  const over = new Promise((done) => {
    // As when the program isn't built.
    child.once("error", (error) => end({ code: null, reason: error.message }));
    child.once("close", (code, signal) => {
      end({ code, reason: `The program ended, by ${signal ?? "itself"}` });
      done();
    });
  });
  createInterface({ input: child.stdout }).on("line", (line) => {
    const said = JSON.parse(line);
    if (said.log) logs.push(said.log.line);
    if (said.ended) end({ code: said.ended.code, reason: said.ended.reason });
  });
  const order = (value) => child.stdin.write(`${JSON.stringify(value)}\n`);
  const data = databaseOf(folder);
  const limits = { memoryMb: 128, dataMb: 256 };
  order({ start: { id, package: folder, core: socket, data, ...limits } });
  t.after(async () => {
    child.stdin.end();
    await over;
    await core.close();
  });

  return {
    core,
    logs,
    ended,
    stop: (withinMs) => {
      order({ stop: { id, withinMs } });
      return ended;
    },
    /** How the app's preparation went, or how the box ended before it. */
    async prepared() {
      const first = await Promise.race([core.hello, ended]);
      if (first.type !== "hello") return first;
      core.welcome();
      return Promise.race([core.prepared, ended]);
    },
    start: () => core.call({ kind: "start", reason: "started" }),
    action: (action, input = {}) =>
      core.call({ kind: "action", action, input }),
    event: (event) => core.call({ kind: "event", event }),
    /** Waits until the app has logged this line, or its box is over. */
    async logged(line) {
      while (logs.at(-1) !== line) {
        const over = await Promise.race([ended, delay(20)]);
        assert.equal(over, undefined);
      }
    },
    async stopWell() {
      assert.deepEqual(await this.stop(2_000), { code: 0, reason: "Stopped" });
      assert.deepEqual(core.violations, []);
      assert.deepEqual(core.refused, []);
    },
  };
}

const zurich = {
  latitude: 47.3769,
  longitude: 8.5417,
  elevation: null,
  timeZone: "Europe/Zurich",
};
const lamp = { device: "lamp", capability: "light" };

// A home with a lamp in its office.
const home = {
  ...emptyHome(),
  permissions: async () => ["places.location", "net:api.open-meteo.com"],
  location: async () => zurich,
  places: async () => ({
    ...(await emptyHome().places()),
    rooms: [{ id: "office", name: "Office", floorId: null }],
  }),
  devices: async () => [
    {
      id: "lamp",
      name: "Lamp",
      roomId: "office",
      driverName: "Lamp",
      type: "light",
      availability: "online",
      lastSeenAt: null,
      firmware: null,
      probe: false,
      capabilities: [
        {
          id: "light",
          kind: "light",
          features: {
            brightness: true,
            colorTemperature: { min: 153, max: 454 },
          },
          state: { on: false, brightness: 60 },
          observed: { on: false, brightness: 60 },
        },
      ],
    },
  ],
  device: async (id) => (await home.devices()).find((each) => each.id === id),
  // Weather asks for its forecast again, and keeps where it is for.
  fetch: async () => ({ status: 500, headers: {}, body: "" }),
};

// What each app is asked to do, the rows it leaves, and what it answers from
// them when it starts again.
const apps = {
  energy: {
    async work(box) {
      const settings = {
        source: "oil",
        sourceName: "Oil boiler",
        distribution: "floor",
        distributionName: "Ground floor",
        outside: "weather",
        flow: null,
        back: null,
        tank: true,
        battery: false,
        capacity: 4000,
        reserve: 300,
        lead: 14,
        currency: "CHF",
        tankName: "Öltank Süd",
        batteryName: "Home",
        batteryCapacity: 13.5,
        charge: null,
      };
      const change = { type: "setup", settings };
      return box.action("energy.update", { revision: 0, change });
    },
    rows: ["SELECT count(*) AS n FROM installation", [{ n: 1 }]],
    async again(box) {
      const { value } = await box.action("energy.overview");
      assert.equal(value.revision, 1);
      assert.match(JSON.stringify(value), /Öltank Süd/);
    },
  },
  moods: {
    work: (box) =>
      box.action("moods.createMood", {
        roomId: "office",
        name: "Abends 🌙",
        lights: [{ ...lamp, state: { on: true, brightness: 40 } }],
      }),
    rows: ["SELECT name FROM moods", [{ name: "Abends 🌙" }]],
    async again(box) {
      const { value } = await box.action("moods.moods", { roomId: "office" });
      assert.match(JSON.stringify(value), /Abends 🌙/);
    },
  },
  "natural-light": {
    work: (box) =>
      box.action("naturalLight.follow", { ...lamp, follow: false }),
    rows: [
      "SELECT device_id, capability_id FROM left_out_lights",
      [{ device_id: "lamp", capability_id: "light" }],
    ],
    async again(box) {
      const { ok } = await box.action("naturalLight.check");
      assert.equal(ok, true);
    },
  },
  weather: {
    work: (box) => box.event({ name: "location.changed", location: zurich }),
    rows: ["SELECT id FROM forecast_location", [{ id: 1 }]],
    async again() {},
  },
};

for (const [name, app] of Object.entries(apps)) {
  const packageDir = join(root, "catalog/apps", name);

  test(`${name} makes its database, works, and finds it all when it starts again`, async (t) => {
    const bundle = await readFile(join(packageDir, "dist/box.js"), "utf8");
    const folder = await install(t, { packageDir, bundle });
    const start = async () => {
      const box = await run(t, { folder, calls: home });
      assert.deepEqual(await box.prepared(), { ready: true });
      assert.deepEqual(await box.start(), { ok: true });
      await box.core.beat();
      return box;
    };
    const first = await start();
    const outcome = await app.work(first);
    assert.equal(outcome.ok, true, JSON.stringify(outcome));
    await first.stopWell();
    const [sql, wanted] = app.rows;
    assert.deepEqual(rowsIn(folder, sql), wanted);

    const second = await start();
    await app.again(second);
    await second.stopWell();
    assert.deepEqual(rowsIn(folder, sql), wanted);
    const journal = join(packageDir, "migrations/meta/_journal.json");
    const { entries } = JSON.parse(await readFile(journal, "utf8"));
    const applied = rowsIn(folder, "SELECT * FROM __drizzle_migrations");
    assert.equal(applied.length, entries.length);
  });

  test(`${name}'s own tests pass in a box`, async (t) => {
    const { bundle, files } = await bundleTests(packageDir);
    let passed = 0;
    const left = [...files];
    const runNext = async () => {
      for (let file; (file = left.shift());) {
        const named = `globalThis.testFile = ${JSON.stringify(file)};\n${bundle}`;
        const box = await run(t, { packageDir, bundle: named });
        assert.deepEqual(await box.prepared(), { ready: true }, file);
        assert.deepEqual(await box.start(), { ok: true });
        await box.logged("done");
        const failed = box.logs.filter((line) => line.startsWith("failed "));
        assert.equal(failed.length, 0, `${file}\n${failed.join("\n\n")}`);
        const count = box.logs.filter((line) => line.startsWith("passed "));
        assert.ok(count.length > 0, file);
        passed += count.length;
        await box.stop(2_000);
      }
    };
    await Promise.all([runNext(), runNext(), runNext()]);
    t.diagnostic(`${passed} tests of ${files.length} files`);
  });
}

async function testBundle(t, entry = "index.ts") {
  const folder = await mkdtemp(join(tmpdir(), "box-build-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const outfile = join(folder, "box.js");
  await buildBox(testApp, { entry, outfile });
  return readFile(outfile, "utf8");
}

/** What a box logged but its last line, against what Node answers. */
function assertSame(box, answers) {
  const answered = box.logs.slice(0, -1).flatMap((line) => JSON.parse(line));
  let asked = 0;
  for (const answer of answers) assert.equal(answered[asked++], answer);
  assert.equal(asked, answered.length);
}

test("dates, numbers, lists and names' order are as Node writes them", async (t) => {
  const box = await run(t, {
    packageDir: testApp,
    bundle: await testBundle(t, "languages.ts"),
  });
  assert.deepEqual(await box.prepared(), { ready: true });
  const started = await Promise.race([box.start(), box.ended]);
  assert.deepEqual(started, { ok: true });
  await box.logged("done");
  assertSame(box, answers(Intl));
});

test("keys, hashes, ciphers and Buffers are as Node's", async (t) => {
  const box = await run(t, {
    packageDir: testApp,
    bundle: await testBundle(t, "node.ts"),
  });
  assert.deepEqual(await box.prepared(), { ready: true });
  const started = await Promise.race([box.start(), box.ended]);
  assert.deepEqual(started, { ok: true });
  await box.logged("done");
  assertSame(box, nodeAnswers());
});

const waits = [
  "await",
  "then",
  "thenable",
  "all",
  "all-then",
  "returned-by-then",
  "returned-by-async",
  "resolved-with",
  "for-await-1",
  "for-await-2",
  "for-of-await",
  "timer",
  "microtask",
  "finally",
  "catch",
  "transaction",
];

test("the test app's calls follow their deliveries across every wait", async (t) => {
  const box = await run(t, {
    packageDir: testApp,
    bundle: await testBundle(t),
    calls: { ...emptyHome(), device: async () => undefined },
  });
  assert.deepEqual(await box.prepared(), { ready: true });
  assert.deepEqual(await box.start(), { ok: true });
  const deliver = (id) =>
    box.core.issue({
      kind: "event",
      event: { name: "device.changed", device: { id } },
    });
  const first = deliver("first");
  const second = deliver("second");
  assert.deepEqual(await first.answer, { ok: true });
  assert.deepEqual(await second.answer, { ok: true });
  // The start's own timer has run by now: it takes 20 ms, the waits longer.
  const start = box.core.requests.find((each) => each.method === "follow");
  const made = box.core.requests
    .filter((each) => each.method === "device")
    .map(({ call, params }) => `${params[0]} by ${call}`);
  assert.deepEqual(
    made.sort(),
    [
      ...waits.map((step) => `first:${step} by ${first.id}`),
      ...waits.map((step) => `second:${step} by ${second.id}`),
      `start:timer by ${start.call}`,
    ].sort(),
  );
  assert.deepEqual(await box.stop(2_000), { code: 0, reason: "Stopped" });
  assert.deepEqual(box.logs, ["stop:shutdown", "stop:done"]);
  assert.deepEqual(box.core.violations, []);
  assert.deepEqual(box.core.refused, []);
});

test("an app whose stop hook never ends stops at its deadline", async (t) => {
  const box = await run(t, {
    packageDir: testApp,
    bundle: await testBundle(t),
    calls: { ...emptyHome(), settings: async () => ({ holdStop: true }) },
  });
  assert.deepEqual(await box.prepared(), { ready: true });
  assert.deepEqual(await box.start(), { ok: true });
  const since = performance.now();
  assert.deepEqual(await box.stop(300), { code: 0, reason: "Stopped" });
  const took = performance.now() - since;
  assert.ok(took >= 290 && took < 3_000, `${took} ms`);
  assert.deepEqual(box.logs, ["stop:shutdown"]);
});

// The drivers' own tests run in a box too, with the devices they need
// (packages/app-testkit/src/boxed-driver.ts).
for (const name of ["apple-home-devices", "esphome", "shelly"]) {
  test(`${name} starts, and starts again on the database it has`, async (t) => {
    const packageDir = join(root, "catalog/apps", name);
    const bundle = await readFile(join(packageDir, "dist/box.js"), "utf8");
    const folder = await install(t, { packageDir, bundle });
    // What a driver says as it starts.
    const calls = {
      ...emptyHome(),
      present: async () => undefined,
      found: async () => undefined,
    };
    for (let n = 0; n < 2; n++) {
      const box = await run(t, { folder, calls });
      assert.deepEqual(await box.prepared(), { ready: true });
      assert.deepEqual(await box.start(), { ok: true });
      await box.core.beat();
      await box.stopWell();
      if (name === "esphome" || existsSync(databaseOf(folder))) {
        assert.deepEqual(rowsIn(folder, "SELECT 1 AS one"), [{ one: 1 }]);
      }
    }
  });
}
