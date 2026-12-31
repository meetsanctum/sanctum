import {
  ActionError,
  lanRanges,
  type ActionErrorCode,
  type AppContext,
  type AppDefinition,
  type DriverDiscovery,
} from "@meetsanctum/app-sdk";
import { buildBox } from "@meetsanctum/app-sdk/box-build";
import {
  driverHooks,
  type CallBody,
  type DriverHook,
} from "@meetsanctum/app-sdk/protocol";
import { spawn } from "node:child_process";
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
import { createInterface } from "node:readline";

import { emptyHome } from "./box.js";
import { callsBehind } from "./context-calls.js";
import { createCorePeer } from "./core-peer.js";

// A driver app in the box program, behind the same definition the app has in
// this process: each hook goes to the box as the core sends it, and what the
// app asks of the core there is asked of the core its context came from here.
// So a driver's own tests run its bundle in the real engine, its connections to
// their fake devices opened by the program.

export type BoxedDriver = {
  /**
   * The box program: its `devices-here` example, which lets an app reach fake
   * devices on this computer.
   */
  program: string;
  packageDir: string;
  /**
   * The module the box runs, in the package, in place of the built app: it
   * makes the app with the options in `globalThis.appOptions`.
   */
  entry: string;
  /** What a test sets, such as its timings: plain data. */
  options: unknown;
  /** The app those options make in this process. */
  app: AppDefinition;
};

const bundles = new Map<string, Promise<string>>();

/** The app's bundle, made once for each test file. */
function bundleOf({ packageDir, entry }: BoxedDriver) {
  let bundle = bundles.get(packageDir);
  if (!bundle) {
    bundle = (async () => {
      const folder = await mkdtemp(join(tmpdir(), "boxed-"));
      try {
        const outfile = join(folder, "box.js");
        await buildBox(packageDir, { entry, outfile });
        return await readFile(outfile, "utf8");
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    })();
    bundles.set(packageDir, bundle);
  }
  return bundle;
}

// An app's database between its runs on one core, as the test core keeps one
// for an app in this process.
const databases = new WeakMap<AppContext, Buffer>();

async function openBox(boxed: BoxedDriver, ctx: AppContext) {
  const { app, packageDir } = boxed;
  const bundle = await bundleOf(boxed);
  const folder = await mkdtemp(join(tmpdir(), "boxed-"));
  const socket = join(folder, "core.sock");
  const manifest = "sanctum-app.json";
  await mkdir(join(folder, "dist"));
  await copyFile(join(packageDir, manifest), join(folder, manifest));
  const migrations = join(packageDir, "migrations");
  if (existsSync(migrations)) {
    await cp(migrations, join(folder, "migrations"), { recursive: true });
  }
  await writeFile(
    join(folder, "dist", "box.js"),
    `globalThis.appOptions = ${JSON.stringify(boxed.options)};\n${bundle}`,
  );
  const data = join(folder, "data", "app.db");
  const kept = databases.get(ctx);
  if (kept) {
    await mkdir(join(folder, "data"));
    await writeFile(data, kept);
  }
  const core = await createCorePeer({
    socket,
    calls: {
      ...emptyHome(),
      ...callsBehind(ctx),
      follow: (name) =>
        ctx.events.on(name as never, async (event) => {
          await call({ kind: "event", event });
        }),
    },
    deadlineMs: 30_000,
  });
  const child = spawn(boxed.program, { stdio: ["pipe", "pipe", "inherit"] });
  const { id } = app;
  const order = (value: object) =>
    child.stdin.write(`${JSON.stringify(value)}\n`);

  let end!: (reason: string) => void;
  const ended = new Promise<string>((done) => (end = done));
  child.once("error", (error) => end(error.message));
  const over = new Promise<void>((done) =>
    child.once("close", () => {
      end("The program ended");
      done();
    }),
  );
  // Fails what waits on a box that is over.
  const orEnd = <T>(work: Promise<T>) =>
    Promise.race([
      work,
      ended.then((reason): never => {
        throw new Error(`The box ended: ${reason}`);
      }),
    ]);

  // As the core does, from what its network announces: each device's address
  // and port, and the ports devices hand out for a session where the app asks
  // for them. No call about a device comes before the box may reach it.
  const ranges = lanRanges(app.permissions.map((each) => each.id));
  let count = 0;
  const addresses = new Set<string>();
  const ports = new Set<number>();
  const held = new Map<number, () => void>();
  const reach = () => ({
    count,
    addresses: [...addresses],
    ports: [
      ...ports,
      ...ranges.flatMap(({ from, to }) => (from < to ? [[from, to]] : [])),
    ],
  });
  async function allow({ found }: DriverDiscovery) {
    for (const each of found) {
      for (const address of each.addresses) addresses.add(address);
      ports.add(each.port);
    }
    count += 1;
    const holds = new Promise<void>((done) => held.set(count, done));
    order({ reach: { id, ...reach() } });
    await orEnd(holds);
  }

  createInterface({ input: child.stdout }).on("line", (line) => {
    const said = JSON.parse(line) as {
      reaches?: { count: number };
      ended?: { reason: string };
    };
    if (said.reaches) held.get(said.reaches.count)?.();
    if (said.ended) end(said.ended.reason);
  });

  async function call(body: CallBody) {
    const outcome = await orEnd(core.call(body));
    if (outcome.ok) return outcome.value;
    throw outcome.code
      ? new ActionError(outcome.code as ActionErrorCode, outcome.message)
      : new Error(outcome.message);
  }

  async function close() {
    child.stdin.end();
    await over;
    await core.close();
    await rm(folder, { recursive: true, force: true });
  }

  try {
    order({
      start: {
        ...{ id, package: folder, core: socket, memoryMb: 64 },
        ...{ data, dataMb: 32 },
        reach: reach(),
      },
    });
    await orEnd(core.hello);
    core.welcome();
    const prepared = await orEnd(core.prepared);
    if (!prepared.ready) throw new Error(prepared.message);
  } catch (error) {
    await close();
    throw error;
  }

  return {
    allow,
    call,
    async stop() {
      try {
        await call({ kind: "stop", reason: "shutdown" });
        order({ stop: { id, withinMs: 2_000 } });
        const reason = await ended;
        const wrong = [...core.violations, ...core.refused];
        if (reason !== "Stopped" || wrong.length > 0) {
          throw new Error([reason, ...wrong].join("; "));
        }
        if (existsSync(data)) databases.set(ctx, await readFile(data));
      } finally {
        await close();
      }
    },
  };
}

export function boxedDriver(boxed: BoxedDriver): AppDefinition {
  const { app } = boxed;
  let box: Awaited<ReturnType<typeof openBox>> | undefined;
  const call = (body: CallBody) => {
    if (!box) throw new Error("The box isn't running");
    return box.call(body);
  };
  const hook =
    (name: DriverHook) => async (_ctx: AppContext, params: unknown) =>
      call({ kind: "driver", hook: name, params });
  const hooks = driverHooks
    .filter((name) => app.driver && Object.hasOwn(app.driver, name))
    .map((name) => [name, hook(name)]);
  return {
    ...app,
    async start(ctx) {
      box = await openBox(boxed, ctx);
      // Hooks may come from here on: the app's runner has them wait.
      await box.call({ kind: "start", reason: "started" });
    },
    async stop() {
      const was = box;
      box = undefined;
      await was?.stop();
    },
    actions: app.actions.map((action) => ({
      ...action,
      run: (_ctx, input) => call({ kind: "action", action: action.id, input }),
    })),
    driver: app.driver && {
      ...app.driver,
      ...Object.fromEntries(hooks),
      async discovered(ctx: AppContext, discovery: DriverDiscovery) {
        await box?.allow(discovery);
        await hook("discovered")(ctx, discovery);
      },
    },
  };
}
