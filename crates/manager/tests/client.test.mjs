// The core's own client of the manager, as built, with the built manager and box
// program in place of the made-up managers of `apps/core/test/manager.test.ts`:
// both ends read the same requests and answers. Build the core and both programs
// first, then run `node --test crates/manager/tests/client.test.mjs`.

import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const { createManagerClient, ManagerRefusal, ManagerUnavailable } =
  await import(pathToFileURL(join(root, "apps/core/dist/manager.js")));

const isWindows = process.platform === "win32";
const built = process.env.SANCTUM_BUILT ?? join(root, "target", "debug");
const app = "sanctum.example";
const other = "sanctum.other";
const limits = { memoryMb: 64, dataMb: 64 };
const lan = (count, addresses) => ({
  core: "core-1",
  count,
  addresses,
  ports: [80],
});

let folder;
let manager;
let ended;
let client;
let staged;

async function until(what, look) {
  const by = performance.now() + 20_000;
  for (;;) {
    const found = await look();
    if (found) return found;
    if (performance.now() > by) throw new Error(`Waited too long for ${what}`);
    await delay(50);
  }
}

/** The ids of the box programs this manager started. */
async function boxPrograms() {
  const [command, ...rest] = isWindows
    ? [
        "powershell",
        "-NoProfile",
        "-Command",
        `Get-CimInstance Win32_Process -Filter "ParentProcessId=${manager.pid}" | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.Name)" }`,
      ]
    : ["ps", "-axo", "pid=,ppid=,comm="];
  const { stdout } = await promisify(execFile)(command, rest, {
    maxBuffer: 1 << 24,
  });
  return stdout
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(([, parent, name]) => {
      return Number(parent) === manager.pid && name?.includes("sanctum-box");
    })
    .map(([pid]) => Number(pid));
}

before(async () => {
  // Short, as the paths of sockets must be.
  folder = await mkdtemp(join(tmpdir(), "sc-"));
  const data = join(folder, "d");
  for (const id of [app, other]) {
    await mkdir(join(folder, "built", id, "dist"), { recursive: true });
    const manifest = { id, version: "1.0.0", permissions: [] };
    await writeFile(
      join(folder, "built", id, "sanctum-app.json"),
      JSON.stringify(manifest),
    );
    await writeFile(
      join(folder, "built", id, "dist/box.js"),
      "sanctumBox.listen((event) => { if (event.type === 'stop') sanctumBox.end(0, 'Stopped'); });",
    );
  }
  // In the core's place: it does nothing until the manager lets go of it.
  const core = join(folder, "core.mjs");
  await writeFile(core, "process.stdin.resume();\n");
  manager = spawn(
    join(built, isWindows ? "sanctum.exe" : "sanctum"),
    [
      ["run", "--node", process.execPath, "--core", core, "--data", data],
      ["--apps", join(folder, "built")],
      ["--this-computer-only", "--no-discovery"],
    ].flat(),
    { stdio: ["ignore", "inherit", "inherit"] },
  );
  ended = new Promise((done) => manager.once("close", done));
  client = createManagerClient({
    socketPath: join(data, "manager.sock"),
    homeId: randomUUID(),
    log: () => undefined,
    retry: { firstMs: 50, maxMs: 200 },
  });
  staged = await client.stagedApps(20_000, { requireAnswer: true });
  await until("both box programs", async () => {
    return (await boxPrograms()).length === 2;
  });
});

after(async () => {
  client?.close();
  manager?.kill(isWindows ? "SIGKILL" : "SIGTERM");
  await ended;
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});

const start = (id, more = {}) =>
  client.startAppContainer(id, {
    folder: staged[id].folder,
    ...limits,
    ...more,
  });

test("it lists what is staged, and says what it can do", async () => {
  assert.deepEqual(Object.keys(staged).sort(), [app, other]);
  assert.equal(staged[app].version, "1.0.0");
  client.followCapabilities();
  const can = await until("what it can do", () => {
    const known = client.capabilities();
    return known.appContainers && known;
  });
  const { appContainers, memoryLimits, lan: reaches, deletesData } = can;
  assert.deepEqual(
    [appContainers, memoryLimits, reaches, deletesData],
    [true, true, true, true],
  );
  assert.equal(can.reserves, false);
});

test("it says which host this is, and hears whose home it is", async () => {
  client.learnHostId();
  await until("the host's id", () => client.hostId());
  await client.reportClaimed(false);
  const resources = await client.hostResources();
  assert.ok(resources.processor.cores > 0);
});

test("an app starts, is kept, reaches what each policy says and stops", async () => {
  assert.deepEqual(await client.appContainer(app), { state: "none" });
  const first = await start(app, { lan: lan(1, ["192.168.1.40"]) });
  assert.equal(first.kept, false);
  const { manager: by, holder } = first.lan;
  assert.deepEqual(first.lan, {
    core: "core-1",
    count: 1,
    manager: by,
    holder,
  });
  const change = (count, more = {}) =>
    client.applyLanPolicy(app, {
      ...lan(count, []),
      manager: by,
      holder,
      ...more,
    });

  assert.equal((await change(2)).count, 2);
  await assert.rejects(change(2), ManagerRefusal);
  await assert.rejects(change(3, { holder: "h0" }), ManagerRefusal);
  const again = await start(app, { keep: true, lan: lan(4, []) });
  assert.equal(again.kept, true);
  assert.equal(again.lan.holder, holder);
  assert.equal((await client.appContainer(app)).state, "running");

  await client.stopAppContainer(app, { off: true });
  const { state, exitCode } = await client.appContainer(app);
  assert.deepEqual([state, exitCode], ["stopped", 0]);
  await client.removeAppContainer(app);
  await client.deleteAppData(app);
  assert.deepEqual(await client.appContainer(app), { state: "none" });
});

test("what it doesn't do is refused in the way the core expects", async () => {
  const unknown = start(app, { folder: "1.0.0+0000000000000000" });
  await assert.rejects(unknown, ManagerRefusal);
  const needs = [{ app, memoryMb: 64, dataMb: 64 }];
  await assert.rejects(client.appCapacity(needs), ManagerUnavailable);
  const update = client.beginAppUpdate(app, {
    id: "update-1",
    from: { version: "1.0.0", folder: staged[app].folder },
    to: { version: "1.1.0", folder: "1.1.0+abc" },
    file: "app.db",
  });
  await assert.rejects(update, (error) => {
    assert.ok(error instanceof ManagerRefusal);
    assert.equal(error.code, "no_copies");
    return true;
  });
  assert.deepEqual(await client.appUpdates(), {});
  assert.equal(await client.keptAppCopy(app), null);
  assert.deepEqual(await client.zigbeeSticks(), []);
});

test("a box program killed outright is back, and its apps are not at fault", async () => {
  await start(app);
  await start(other);
  const killed = await boxPrograms();
  for (const pid of killed) process.kill(pid, "SIGKILL");

  for (const id of [app, other]) {
    const stands = await until(`${id} to have ended`, async () => {
      const container = await client.appContainer(id);
      return container.state === "stopped" && container;
    });
    assert.equal(stands.blameless, true);
  }
  await until("new programs", async () => {
    const now = await boxPrograms();
    return now.length === 2 && !now.some((pid) => killed.includes(pid));
  });
  for (const id of [app, other]) {
    assert.equal((await start(id)).kept, false);
    assert.equal((await client.appContainer(id)).state, "running");
  }
  const log = await readFile(join(folder, "d/logs/background.log"), "utf8");
  assert.ok(!log.includes("panicked"), log);
});
