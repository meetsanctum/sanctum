// Real bundles in the real engine: the app SDK's test app, and the apps the
// catalog builds for a box. A fake core is at the other end of each one's
// connection. Build the program, the test kit and the apps first, then run
// `node --test crates/box/tests/apps.test.mjs`.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { buildBox } from "../../../packages/app-sdk/dist/box-build.js";
import { answers } from "../../../packages/app-sdk/test/intl-cases.ts";
import { emptyHome } from "../../../packages/app-testkit/dist/box.js";
import { createCorePeer } from "../../../packages/app-testkit/dist/core-peer.js";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const program =
  process.env.SANCTUM_BOX ?? join(root, "target", "debug", "sanctum-box");
const testApp = join(root, "packages/app-testkit/test/box-app");

// A box has no database, and every app opens one before it is ready. Put ahead
// of a bundle, this answers as an empty one that forgets what it is told.
const forgetfulDatabase = `(() => {
  const box = sanctumBox;
  let open = false;
  box.openDatabase = box.syncDatabase = () => {};
  box.inTransaction = () => open;
  box.query = (sql, _params, method) => {
    if (/^\\s*begin/i.test(sql)) open = true;
    if (/^\\s*(commit|rollback)\\s*;?\\s*$/i.test(sql)) open = false;
    return method === "get" ? {} : { rows: [] };
  };
})();
`;

/** Runs a package's bundle in a box of its own, until the test is over. */
async function run(
  t,
  { packageDir, bundle, before = "", calls = emptyHome() },
) {
  const folder = await mkdtemp(join(tmpdir(), "box-"));
  const manifest = join(folder, "sanctum-app.json");
  const socket = join(folder, "core.sock");
  await mkdir(join(folder, "dist"));
  await copyFile(join(packageDir, "sanctum-app.json"), manifest);
  await writeFile(join(folder, "dist/box.js"), before + bundle);
  const { id } = JSON.parse(await readFile(manifest, "utf8"));
  const core = await createCorePeer({ socket, calls });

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
  order({ start: { id, package: folder, core: socket, memoryMb: 128 } });
  t.after(async () => {
    child.stdin.end();
    await over;
    await core.close();
    await rm(folder, { recursive: true, force: true });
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
  };
}

for (const name of ["energy", "moods", "natural-light", "weather"]) {
  const packageDir = join(root, "catalog/apps", name);
  const read = () => readFile(join(packageDir, "dist/box.js"), "utf8");

  test(`${name}'s bundle loads, meets the core and asks for its database`, async (t) => {
    const box = await run(t, { packageDir, bundle: await read() });
    assert.deepEqual(await box.prepared(), {
      ready: false,
      message: "This box has no database",
    });
    assert.deepEqual(await box.ended, {
      code: 1,
      reason: `sanctum.${name} could not get ready: This box has no database`,
    });
    assert.deepEqual(box.core.violations, []);
  });

  test(`${name} gets ready and starts with an empty database`, async (t) => {
    const box = await run(t, {
      packageDir,
      bundle: await read(),
      before: forgetfulDatabase,
    });
    assert.deepEqual(await box.prepared(), { ready: true });
    assert.deepEqual(await box.start(), { ok: true });
    await box.core.beat();
    assert.deepEqual(await box.stop(2_000), { code: 0, reason: "Stopped" });
    assert.deepEqual(box.core.violations, []);
    assert.deepEqual(box.core.refused, []);
  });
}

async function testBundle(t, entry = "index.ts") {
  const folder = await mkdtemp(join(tmpdir(), "box-build-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const outfile = join(folder, "box.js");
  await buildBox(testApp, { entry, outfile });
  return readFile(outfile, "utf8");
}

test("dates, numbers, lists and names' order are as Node writes them", async (t) => {
  const box = await run(t, {
    packageDir: testApp,
    bundle: await testBundle(t, "languages.ts"),
    before: forgetfulDatabase,
  });
  assert.deepEqual(await box.prepared(), { ready: true });
  const started = await Promise.race([box.start(), box.ended]);
  assert.deepEqual(started, { ok: true });
  while (box.logs.at(-1) !== "done") {
    const over = await Promise.race([box.ended, delay(20)]);
    assert.equal(over, undefined);
  }
  const answered = box.logs.slice(0, -1).flatMap((line) => JSON.parse(line));
  let asked = 0;
  for (const answer of answers(Intl)) assert.equal(answered[asked++], answer);
  assert.equal(asked, answered.length);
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
    before: forgetfulDatabase,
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
    before: forgetfulDatabase,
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
