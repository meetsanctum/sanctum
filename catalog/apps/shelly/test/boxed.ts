import {
  ActionError,
  type ActionErrorCode,
  type AppContext,
  type AppDefinition,
  type DriverDiscovery,
} from "@meetsanctum/app-sdk";
import { buildBox } from "@meetsanctum/app-sdk/box-build";
import type { CallBody, DriverHook } from "@meetsanctum/app-sdk/protocol";
import {
  createCorePeer,
  emptyHome,
  type PeerCalls,
} from "@meetsanctum/app-testkit/box";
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
import { fileURLToPath } from "node:url";

import type { DriverOptions } from "../src/driver.js";
import { createShellyApp } from "../src/index.js";

// The app in the box program, behind the same definition the app has in this
// process: each hook goes to the box as the core sends it, and what the app
// asks of the core there is asked of the context the hook was given here. So
// the driver's own tests run its bundle in the real engine, its connections to
// the fake Shellys opened by the program.

const packageDir = fileURLToPath(new URL("..", import.meta.url));

let bundled: Promise<string> | undefined;

/** The app's bundle, made once for each test file. */
function bundle() {
  bundled ??= (async () => {
    const folder = await mkdtemp(join(tmpdir(), "shelly-"));
    try {
      const outfile = join(folder, "box.js");
      await buildBox(packageDir, { entry: "test/box-entry.ts", outfile });
      return await readFile(outfile, "utf8");
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  })();
  return bundled;
}

// The driver keeps nothing in a database, and this program's boxes have none:
// this answers in place of an empty one.
const noDatabase = `sanctumBox.openDatabase = sanctumBox.syncDatabase = () => {};
sanctumBox.inTransaction = () => false;
sanctumBox.query = () => ({ rows: [] });
`;

/** The core's calls the driver makes, asked of its context in this process. */
const callsOf = (ctx: AppContext): PeerCalls => ({
  ...emptyHome(),
  devices: () => ctx.devices.list() as never,
  register: (input) => ctx.devices.register(input),
  report: (input) => ctx.devices.report(input),
  present: (input) => ctx.devices.present(input),
  problem: (input) => ctx.devices.problem(input),
  found: (input) => ctx.devices.found(input),
  secret: (name) => ctx.secrets.get(name),
  putSecret: ({ name, value }) => ctx.secrets.set(name, value),
  removeSecret: (name) => ctx.secrets.delete(name),
});

async function openBox(
  program: string,
  options: DriverOptions,
  ctx: AppContext,
) {
  const folder = await mkdtemp(join(tmpdir(), "shelly-"));
  const socket = join(folder, "core.sock");
  await mkdir(join(folder, "dist"));
  await copyFile(
    join(packageDir, "sanctum-app.json"),
    join(folder, "sanctum-app.json"),
  );
  await writeFile(
    join(folder, "dist", "box.js"),
    `${noDatabase}globalThis.shellyOptions = ${JSON.stringify(options)};\n${await bundle()}`,
  );
  const core = await createCorePeer({
    socket,
    calls: {
      ...callsOf(ctx),
      follow: (name) =>
        ctx.events.on(name as never, async (event) => {
          await call({ kind: "event", event });
        }),
    },
    deadlineMs: 30_000,
  });
  const child = spawn(program, { stdio: ["pipe", "pipe", "inherit"] });
  const id = createShellyApp().id;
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
  // and port, and no call about one before the box may reach it.
  let count = 0;
  const addresses = new Set<string>();
  const ports = new Set<number>();
  const held = new Map<number, () => void>();
  const reach = () => ({
    count,
    addresses: [...addresses],
    ports: [...ports],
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
    start: () => call({ kind: "start", reason: "started" }),
    hook: (hook: DriverHook, params?: unknown) =>
      call({ kind: "driver", hook, params }),
    async stop() {
      try {
        await call({ kind: "stop", reason: "shutdown" });
        order({ stop: { id, withinMs: 2_000 } });
        const reason = await ended;
        const wrong = [...core.violations, ...core.refused];
        if (reason !== "Stopped" || wrong.length > 0) {
          throw new Error([reason, ...wrong].join("; "));
        }
      } finally {
        await close();
      }
    },
  };
}

export function boxedApp(
  program: string,
  options: DriverOptions,
): AppDefinition {
  const app = createShellyApp(options);
  let box: Awaited<ReturnType<typeof openBox>> | undefined;
  const running = () => {
    if (!box) throw new Error("The box isn't running");
    return box;
  };
  return {
    ...app,
    async start(ctx) {
      box = await openBox(program, options, ctx);
      // Hooks may come from here on: the app's runner has them wait.
      await box.start();
    },
    async stop() {
      const was = box;
      box = undefined;
      await was?.stop();
    },
    driver: {
      ...app.driver!,
      async command(_ctx, command) {
        await running().hook("command", command);
      },
      async discovered(_ctx, discovery) {
        await running().allow(discovery);
        await running().hook("discovered", discovery);
      },
      add: async (_ctx, add) => (await running().hook("add", add)) as never,
      async cancelAdd(_ctx, cancel) {
        await running().hook("cancelAdd", cancel);
      },
      repair: async (_ctx, repair) =>
        (await running().hook("repair", repair)) as never,
      async remove(_ctx, removal) {
        await running().hook("remove", removal);
      },
    },
  };
}
