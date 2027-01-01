// A whole home for a test: the built manager with the real core and the apps the
// catalog builds, in a data folder of its own, on this computer alone.

import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const root = fileURLToPath(new URL("../../../..", import.meta.url));
const built = process.env.SANCTUM_BUILT ?? join(root, "target", "debug");
export const isWindows = process.platform === "win32";
const program = (name) => join(built, isWindows ? `${name}.exe` : name);
const from = (path) => createRequire(join(root, path, "package.json"));
const load = (path) => import(pathToFileURL(path));

const { buildBox } = await load(
  join(root, "packages/app-sdk/dist/box-build.js"),
);
const { toStaticManifest } = await load(
  join(root, "packages/app-sdk/dist/index.js"),
);
const { keyStretching } = await load(
  join(root, "packages/auth-protocol/dist/index.js"),
);
const opaque = from("apps/core")("@serenity-kit/opaque");

export const lights = "sanctum.example";
export const moods = "sanctum.moods";
const coreFile = join(root, "apps/core/dist/index.js");
const patience = 30_000;

/** Waits until `look` returns something, and returns it. */
export async function until(what, look, limitMs = patience) {
  const by = performance.now() + limitMs;
  for (;;) {
    const found = await look();
    if (found) return found;
    if (performance.now() > by) throw new Error(`Waited too long for ${what}`);
    await delay(50);
  }
}

/** Two free ports of this computer. */
async function freePorts() {
  const servers = [createServer(), createServer()];
  const ports = [];
  for (const server of servers) {
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    ports.push(server.address().port);
  }
  await Promise.all(
    servers.map((server) => new Promise((done) => server.close(done))),
  );
  return ports;
}

/** Every process there is: its id, its parent's, and the command it runs. */
async function processes() {
  const run = promisify(execFile);
  if (isWindows) {
    const list =
      "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress";
    const { stdout } = await run("powershell", ["-NoProfile", "-c", list], {
      maxBuffer: 1 << 26,
    });
    return JSON.parse(stdout).map((each) => ({
      pid: each.ProcessId,
      parent: each.ParentProcessId,
      command: each.CommandLine ?? "",
    }));
  }
  const { stdout } = await run("ps", ["-axo", "pid=,ppid=,command="], {
    maxBuffer: 1 << 26,
  });
  return stdout.split("\n").flatMap((line) => {
    const [, pid, parent, command] =
      line.match(/^\s*(\d+)\s+(\d+)\s(.*)$/) ?? [];
    return pid ? [{ pid: Number(pid), parent: Number(parent), command }] : [];
  });
}

/** Those of some processes that still run. */
export async function left(pids) {
  return (await processes()).filter(({ pid }) => pids.includes(pid));
}

/** Ends a process, which may have ended by now. */
function end(pid) {
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

/** The folder of built apps for a home: the catalog's, and the test's lights. */
async function buildApps(folder) {
  const apps = join(folder, "built");
  await mkdir(apps);
  const catalog = join(root, "catalog/apps");
  for (const name of await readdir(catalog)) {
    if (!existsSync(join(catalog, name, "dist/box.js"))) continue;
    for (const part of [
      "sanctum-app.json",
      "dist/box.js",
      "migrations",
      "pages",
      "LICENSE",
    ]) {
      const path = join(catalog, name, part);
      if (existsSync(path)) {
        await cp(path, join(apps, name, part), { recursive: true });
      }
    }
  }
  // Beside the packages it imports, as an app in the repository is.
  const source = join(folder, "source");
  await cp(fileURLToPath(new URL("lights", import.meta.url)), source, {
    recursive: true,
  });
  await symlink(
    join(root, "catalog/apps/moods/node_modules"),
    join(source, "node_modules"),
    "junction",
  );
  const outfile = join(apps, "lights/dist/box.js");
  await mkdir(dirname(outfile), { recursive: true });
  await buildBox(source, { outfile });
  const { default: app } = await load(join(source, "index.js"));
  await writeFile(
    join(apps, "lights/sanctum-app.json"),
    JSON.stringify(toStaticManifest(app)),
  );
  return apps;
}

/** A home that runs until the test is over. */
export async function startHome(t) {
  // Short, since the paths of sockets must be.
  const folder = await mkdtemp(join(isWindows ? tmpdir() : "/tmp", "sh-"));
  const data = join(folder, "d");
  let isOver = false;
  let building;
  let child;
  // What to end if the test fails or runs out of time.
  const seen = new Set();
  t.after(async () => {
    isOver = true;
    if (child?.exitCode === null && child.signalCode === null) {
      await home.programs();
      if ((await home.stop()) === "still running") await home.kill();
    }
    // By their commands too: an id can be another program's by now.
    for (const { pid, command } of await left([...seen])) {
      const isMine = command.includes(coreFile) || command.includes(built);
      if (isMine) end(pid);
    }
    // A build that still runs would write to the folder again.
    await building?.catch(() => undefined);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  building = buildApps(folder);
  const apps = await building;
  const [port, speakerPort] = await freePorts();
  const address = `http://127.0.0.1:${port}`;
  let said = "";
  let ended;
  let token;

  const over = () =>
    Promise.race([ended, delay(patience, "still running", { ref: false })]);

  const home = {
    data,

    async run() {
      // A test that ran out of time goes on beside its clean-up.
      if (isOver) throw new Error("The test is over");
      child = spawn(
        program("sanctum"),
        [
          ["run", "--node", process.execPath],
          ["--core", coreFile],
          ["--data", data, "--apps", apps],
          ["--kit", join(root, "packages/ui-sdk/dist/kit")],
          ["--port", String(port), "--speaker-port", String(speakerPort)],
          ["--this-computer-only", "--plain-http", "--no-discovery"],
        ].flat(),
        { stdio: ["ignore", "ignore", "pipe"] },
      );
      createInterface({ input: child.stderr }).on("line", (line) => {
        said += `${line}\n`;
      });
      ended = new Promise((done) => {
        child.once("error", (error) => done(String(error)));
        child.once("close", (code, signal) => done(code ?? signal));
      });
      await this.answers();
      await this.programs();
    },

    /** Waits until the core serves the home. */
    answers: () =>
      until("the core", async () => {
        const answer = await fetch(`${address}/api/health`, {
          signal: AbortSignal.timeout(5_000),
        }).catch(() => null);
        return answer && (await answer.json()).phase === "running";
      }),

    /**
     * Asks the manager to stop, and waits until it has. Node can't ask on
     * Windows, where this ends it.
     */
    async stop() {
      child.kill(isWindows ? "SIGKILL" : "SIGTERM");
      return over();
    },
    /** Ends the manager with no chance to do anything. */
    async kill() {
      child.kill("SIGKILL");
      return over();
    },

    /** The programs the manager started, by what they run. */
    async programs() {
      const mine = (await processes()).filter(
        ({ parent }) => parent === child.pid,
      );
      const running = (what) =>
        mine.filter(({ command }) => command.includes(what));
      const [core] = running(coreFile);
      for (const { pid } of mine) seen.add(pid);
      return {
        manager: child.pid,
        core: core?.pid,
        boxes: running("sanctum-box"),
      };
    },

    async ask(method, path, body) {
      const answer = await fetch(`${address}${path}`, {
        method,
        signal: AbortSignal.timeout(patience),
        headers: {
          ...(body ? { "content-type": "application/json" } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const text = await answer.text();
      if (!answer.ok) {
        const error = new Error(`${method} ${path}: ${answer.status} ${text}`);
        error.status = answer.status;
        throw error;
      }
      const type = answer.headers.get("content-type") ?? "";
      return type.includes("json") ? JSON.parse(text) : text;
    },
    get: (path) => home.ask("GET", path),
    post: (path, body) => home.ask("POST", path, body),
    /** Calls an app's action. */
    act: (app, action, input = {}) =>
      home.post(`/api/apps/${app}/actions/${action}`, input),

    /** Claims the home for someone who exists only here. */
    async claim() {
      const password = "a password for a test";
      const { clientRegistrationState, registrationRequest } =
        opaque.client.startRegistration({ password });
      const start = await home.post("/api/auth/claim/start", {
        username: "example",
        registrationRequest,
      });
      const { registrationRecord } = opaque.client.finishRegistration({
        clientRegistrationState,
        registrationResponse: start.registrationResponse,
        password,
        keyStretching: {
          "argon2id-custom": { iterations: 1, memory: 8, parallelism: 1 },
        },
      });
      const signedIn = await home.post("/api/auth/claim/finish", {
        registrationId: start.registrationId,
        registrationRecord,
        keyStretching: keyStretching.version,
        person: { name: "Example", colour: "#c5cdac" },
        client: { name: "Test", platform: "macos" },
      });
      token = signedIn.token;
    },

    /** The home's apps. The core refuses until it has installed them. */
    apps: () =>
      until("the home's apps", () =>
        home.get("/api/apps").catch((error) => {
          if (error.status !== 503) throw error;
        }),
      ),
    async app(id) {
      return (await home.apps()).find((app) => app.id === id);
    },
    /** Which run of the test's lights answers, once one does. */
    async lightsRun(before) {
      await home.stands(lights, "running");
      return until("the lights to answer", async () => {
        const told = await home.act(lights, "example.told").catch(() => null);
        return told && told.run !== before && told.run;
      });
    },
    /** Waits until an app stands so. */
    async stands(id, state) {
      return until(`${id} to be ${state}`, async () => {
        const app = await home.app(id);
        return app?.state === state && app;
      });
    },
    /** How often an app failed lately, by the core's count, and how last. */
    async failures(id) {
      const { running } = await home.get(`/api/apps/${id}/running`);
      const { recent, last } = running.restarts;
      return { recent, last: last?.failure };
    },
    /** Does something that stops an app, and waits until its run ended well. */
    async ends(id, work) {
      const before = said.length;
      await work();
      await until(`${id} to end`, () =>
        said.slice(before).includes(`${id} ended with exit code 0`),
      );
    },
    /** Adds an app the home could have, and waits until it runs. */
    async add(id) {
      const available = await until(`${id} on offer`, async () =>
        (await home.get("/api/apps/available")).find((app) => app.id === id),
      );
      await home.post("/api/apps/add", { id, version: available.version });
      return home.stands(id, "running");
    },
  };

  await home.run();
  return home;
}

/** A room with the test's lights in it, and two moods that light it. */
export async function furnish(home) {
  await home.add(lights);
  const room = await home.post("/api/places/rooms/add", { name: "Office" });
  const devices = await until("the lights", async () => {
    const all = await home.get("/api/devices");
    return all.length === 2 && all;
  });
  for (const { id } of devices) {
    await home.post("/api/devices/update", { id, roomId: room.id });
  }
  const made = [];
  for (const [name, brightness] of [
    ["Bright", 80],
    ["Dim", 20],
  ]) {
    const mood = await home.act(moods, "moods.createMood", {
      roomId: room.id,
      name,
      lights: devices.map(({ id }) => ({
        device: id,
        capability: "light",
        state: { on: true, brightness },
      })),
    });
    made.push({ id: (mood.output ?? mood).id, brightness });
  }
  let next = 0;
  /** Presses one mood, then the other, and waits until the lights are so. */
  return async function press() {
    const { id, brightness } = made[next++ % 2];
    const at = Date.now();
    await home.act(moods, "moods.runMood", { id });
    return until("the lights", async () => {
      const told = await home.act(lights, "example.told");
      const states = (await home.get("/api/devices")).map(
        ({ capabilities }) => capabilities[0].state,
      );
      const so = states.every(
        (state) => state?.on && state.brightness === brightness,
      );
      return so && told.at >= at && { at, told: told.at };
    });
  };
}
