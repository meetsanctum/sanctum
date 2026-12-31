import { jobRequest, keptWorkflow } from "@meetsanctum/app-sdk";
import { buildBox } from "@meetsanctum/app-sdk/box-build";
import type { BoxCalls, BoxValue } from "@meetsanctum/app-sdk/box-calls";
import { isTimeZone, localParts } from "@meetsanctum/app-sdk/clock";
import { migrateDatabase } from "@meetsanctum/app-sdk/storage";
import Database from "better-sqlite3";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { connect, isIPv4, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import vm from "node:vm";

import { encryptionCalls } from "./box-encryption.js";
import { createCorePeer, type PeerCalls } from "./core-peer.js";

// A box for tests: an app's bundle runs in a JavaScript context that has only
// the language and a box's calls, as it does on a host, with a fake core on the
// other end of its connection and its database a real file outside it.

export { createCorePeer, type PeerCalls } from "./core-peer.js";

/** What a home with no rooms or devices answers an app as it starts. */
export const emptyHome = (): PeerCalls => ({
  follow: async () => undefined,
  permissions: async () => [],
  permissionsRevision: async () => 0,
  settings: async () => ({}),
  places: async () => ({
    home: {
      name: "Home",
      timeZone: "Europe/Zurich",
      temperatureUnit: "celsius",
      currency: "CHF",
      hourCycle: "24h",
      language: "en",
    },
    floors: [],
    rooms: [],
    zones: [],
  }),
  location: async () => null,
  homeClock: async () => ({
    timeZone: "Europe/Zurich",
    hourCycle: "24h",
    language: "en",
  }),
  devices: async () => [],
  ownEntities: async () => [],
  publish: async () => undefined,
  unpublish: async () => undefined,
  jobs: async () => [],
  scheduleJob: async (request) => {
    const { fresh: _fresh, ...job } = jobRequest.parse(request);
    return { ...job, nextAt: null };
  },
  cancelJob: async () => undefined,
  workflows: async () => [],
  putWorkflow: async (request) => {
    const { key, ...workflow } = keptWorkflow.parse(request);
    const at = new Date().toISOString();
    return {
      ...workflow,
      id: key,
      version: 1,
      createdBy: null,
      app: null,
      appKey: key,
      problems: [],
      warnings: [],
      suspended: [],
      lastRun: null,
      nextRun: null,
      createdAt: at,
      updatedAt: at,
    };
  },
  removeWorkflow: async () => undefined,
});

// Nothing of this realm may reach the bundle: its functions and objects lead
// back to Node through their constructors. So the calls are made inside the
// context, over one function it keeps to itself, and only primitives, copies of
// bytes and JSON cross.
const inside = `(function (cross) {
  "use strict";
  const Bytes = Uint8Array;
  let listener;
  const call = (name, ...args) => {
    const result = cross(name, args);
    if (result.error !== undefined) throw new Error(result.error);
    if (result.bytes !== undefined) return new Bytes(result.bytes);
    if (result.json !== undefined) {
      return JSON.parse(result.json, (_key, value) =>
        value && value.$bytes ? new Bytes(value.$bytes) : value,
      );
    }
    return result.value;
  };
  const names = [
    "app", "end", "log", "connectCore", "connect", "write", "close", "openDatabase",
    "query", "inTransaction", "syncDatabase", "closeDatabase", "setTimer",
    "clearTimer", "random", "sha1", "sha256", "sha512", "hmac",
    "x25519Public", "x25519", "ed25519Public", "ed25519Sign", "ed25519Verify",
    "seal", "open", "encodeUtf8", "decodeUtf8", "parseUrl", "zoneOffset",
  ];
  const calls = {};
  for (const name of names) calls[name] = (...args) => call(name, ...args);
  calls.app = () => {
    const { id, manifest } = call("app");
    return { id, manifest: new Bytes(manifest) };
  };
  calls.listen = (next) => { listener = next; };
  globalThis.sanctumBox = calls;
  return (json, bytes) => {
    const event = JSON.parse(json);
    if (bytes !== undefined) event.bytes = new Bytes(bytes);
    listener(event);
  };
})`;

// What a JavaScript engine for a box doesn't have, though Node's has.
const notTheLanguage = ["Intl", "console", "WebAssembly"];

type Crossing =
  | { value?: unknown }
  | { bytes: Uint8Array }
  | { json: string }
  | { error: string };

export type TestBox = Awaited<ReturnType<typeof startBox>>;

export async function startBox(options: {
  /** The app's package, with sanctum-app.json and migrations. */
  packageDir: string;
  /**
   * The app's module to bundle for this box, as in "src/index.ts". Without it
   * the box runs the package's built dist/box.js.
   */
  entry?: string;
  /** Answers the app's calls to the core. */
  calls?: PeerCalls;
  /** The devices it may connect to, this computer's own among them. */
  reach?: { addresses: string[]; ports: number[] };
}) {
  const manifest = readFileSync(join(options.packageDir, "sanctum-app.json"));
  const { id } = JSON.parse(manifest.toString("utf8")) as { id: string };
  const folder = await mkdtemp(join(tmpdir(), "sanctum-box-"));
  const built = options.entry
    ? join(folder, "box.js")
    : join(options.packageDir, "dist", "box.js");
  if (options.entry) {
    await buildBox(options.packageDir, {
      entry: options.entry,
      outfile: built,
    });
  }
  const bundle = readFileSync(built, "utf8");
  const socket = join(folder, "core.sock");
  const databaseFile = join(folder, "app.db");
  const core = await createCorePeer({ socket, calls: options.calls });

  const logs: string[] = [];
  const connections = new Map<number, Socket>();
  const timers = new Map<number, NodeJS.Timeout>();
  let database: Database.Database | undefined;
  let written: [Socket, Buffer][] = [];
  let isOver = false;
  let lastId = 0;
  let finish!: (end: { code: number; reason: string }) => void;
  const ended = new Promise<{ code: number; reason: string }>(
    (done) => (finish = done),
  );

  // What was written in a turn goes together as it ends.
  function flush() {
    for (const [to, bytes] of written.splice(0)) to.write(bytes);
  }

  function takeDown(code: number, reason: string) {
    if (isOver) return;
    isOver = true;
    flush();
    for (const timer of timers.values()) clearTimeout(timer);
    for (const connection of connections.values()) connection.end();
    database?.close();
    database = undefined;
    finish({ code, reason });
  }

  // Tells the app what happens on a connection, by the id this answers.
  function follow(link: Socket) {
    const connection = ++lastId;
    connections.set(connection, link);
    let failure: string | undefined;
    link.on("connect", () =>
      send({ type: "connected", connection, address: link.localAddress }),
    );
    link.on("data", (chunk: Buffer) =>
      send({ type: "data", connection }, chunk),
    );
    link.on("error", (error: NodeJS.ErrnoException) => {
      failure = error.code ? `${error.code}: ${error.message}` : error.message;
    });
    link.on("close", () => {
      if (!connections.delete(connection)) return;
      send({ type: "closed", connection, error: failure });
    });
    return connection;
  }

  const context = vm.createContext({}, { microtaskMode: "afterEvaluate" });
  for (const name of notTheLanguage) {
    vm.runInContext(`delete globalThis.${name}`, context);
  }
  let deliver: (json: string, bytes?: Uint8Array) => void;

  // One turn: the work, then the context's jobs until none is left.
  function turn(work: () => void) {
    if (isOver) return;
    try {
      work();
      vm.runInContext("", context);
      flush();
    } catch (error) {
      takeDown(1, error instanceof Error ? error.message : String(error));
    }
  }

  const send = (event: object, bytes?: Uint8Array) =>
    turn(() => deliver(JSON.stringify(event), bytes));

  function migrationsIn(name: string) {
    const root = resolve(options.packageDir);
    const full = resolve(root, name);
    if (!full.startsWith(root + sep)) {
      throw new Error(`${name} leads out of the package`);
    }
    return full;
  }

  const open = () => {
    if (!database) throw new Error("The database isn't open");
    return database;
  };

  // Each call with this realm's values, as the box program answers it.
  const calls: Record<string, (...args: never[]) => Crossing> = {
    app: () => ({ value: { id, manifest } }),
    end(code: number, reason: string) {
      takeDown(code, reason);
      return {};
    },
    log(message: string) {
      logs.push(message);
      return {};
    },
    connectCore: () => ({ value: follow(connect(socket)) }),
    connect(address: string, port: number) {
      const { addresses = [], ports = [] } = options.reach ?? {};
      if (isIPv4(address) && addresses.includes(address)) {
        if (ports.includes(port))
          return { value: follow(connect(port, address)) };
      }
      const connection = ++lastId;
      const error = `The app may not reach ${address}:${port}`;
      setImmediate(() => send({ type: "closed", connection, error }));
      return { value: connection };
    },
    write(connection: number, bytes: Uint8Array) {
      const link = connections.get(connection);
      if (link) written.push([link, Buffer.from(bytes)]);
      return {};
    },
    close(connection: number) {
      const link = connections.get(connection);
      connections.delete(connection);
      flush();
      link?.end();
      return {};
    },
    openDatabase(migrations: string | null) {
      database = new Database(databaseFile);
      database.pragma("journal_mode = WAL");
      database.pragma("foreign_keys = ON");
      if (migrations !== null) {
        migrateDatabase(database, migrationsIn(migrations), `${id}'s database`);
      }
      return {};
    },
    query(sql: string, params: BoxValue[], method: string) {
      const statement = open().prepare(sql);
      const values = Array.from(params, (value) =>
        typeof value === "object" && value !== null
          ? Buffer.from(value)
          : value,
      );
      if (method === "run" || !statement.reader) {
        statement.run(values);
        return { json: JSON.stringify({ rows: [] }) };
      }
      statement.raw(true);
      const rows =
        method === "get" ? statement.get(values) : statement.all(values);
      return {
        json: JSON.stringify({ rows }, function (this: any, key, value) {
          const held = this[key];
          return held instanceof Uint8Array ? { $bytes: [...held] } : value;
        }),
      };
    },
    inTransaction: () => ({ value: open().inTransaction }),
    syncDatabase() {
      open().pragma("wal_checkpoint(TRUNCATE)");
      return {};
    },
    closeDatabase() {
      database?.close();
      database = undefined;
      return {};
    },
    setTimer(ms: number) {
      const timer = ++lastId;
      timers.set(
        timer,
        setTimeout(() => {
          timers.delete(timer);
          send({ type: "timer", timer });
        }, ms),
      );
      return { value: timer };
    },
    clearTimer(timer: number) {
      clearTimeout(timers.get(timer));
      timers.delete(timer);
      return {};
    },
    random: (length: number) => ({ bytes: randomBytes(length) }),
    sha1: (bytes: Uint8Array) => ({
      bytes: createHash("sha1").update(Buffer.from(bytes)).digest(),
    }),
    sha256: (bytes: Uint8Array) => ({
      bytes: createHash("sha256").update(Buffer.from(bytes)).digest(),
    }),
    ...encryptionCalls,
    encodeUtf8: (text: string) => ({ bytes: Buffer.from(text, "utf8") }),
    decodeUtf8: (bytes: Uint8Array) => ({
      value: Buffer.from(bytes).toString("utf8"),
    }),
    zoneOffset(timeZone: string, at: number) {
      if (!isTimeZone(timeZone)) return { value: null };
      const { year, month, day, hour, minute, second } = localParts(
        at,
        timeZone,
      );
      const wall = Date.UTC(year, month - 1, day, hour, minute, second);
      return { value: wall / 1000 - Math.floor(at / 1000) };
    },
    parseUrl(url: string, base?: string) {
      let parsed: URL;
      try {
        parsed = new URL(url, base);
      } catch {
        return { json: "null" };
      }
      const parts = {
        href: parsed.href,
        origin: parsed.origin,
        protocol: parsed.protocol,
        username: parsed.username,
        password: parsed.password,
        host: parsed.host,
        hostname: parsed.hostname,
        port: parsed.port,
        pathname: parsed.pathname,
        search: parsed.search,
        hash: parsed.hash,
      } satisfies ReturnType<BoxCalls["parseUrl"]>;
      return { json: JSON.stringify(parts) };
    },
  };

  const cross = (name: string, args: never[]): Crossing => {
    try {
      return calls[name]!(...args);
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  };
  deliver = (
    vm.runInContext(inside, context) as (to: unknown) => typeof deliver
  )(cross);

  return {
    core,
    logs,
    /** Settles when the box says it is over. */
    ended,
    /**
     * Runs the bundle, welcomes the app and starts it, answering with the
     * start's outcome.
     */
    async boot() {
      turn(
        () =>
          void vm.runInContext(bundle, context, { filename: "dist/box.js" }),
      );
      await Promise.race([core.hello, ended]);
      core.welcome();
      const prepared = await Promise.race([core.prepared, ended]);
      if (!("ready" in prepared) || !prepared.ready) {
        throw new Error(
          `The box didn't get ready: ${JSON.stringify(prepared)}`,
        );
      }
      return core.call({ kind: "start", reason: "started" });
    },
    /** How many migrations the app's database has. */
    migrations() {
      const file = new Database(databaseFile, { readonly: true });
      try {
        return file
          .prepare("select count(*) from __drizzle_migrations")
          .pluck()
          .get() as number;
      } finally {
        file.close();
      }
    },
    /** Stops the app, then the box, answering how it ended. */
    async finish() {
      await core.call({ kind: "stop", reason: "restarting" });
      send({ type: "stop", withinMs: 1_000 });
      return ended;
    },
    /** Sends the box's stop event while the app may still be running. */
    stop(withinMs: number) {
      send({ type: "stop", withinMs });
      return ended;
    },
    /** Runs code inside the box, answering with what it evaluates to. */
    evaluate: (code: string) => vm.runInContext(code, context) as unknown,
    async close() {
      takeDown(0, "Closed by the test");
      await core.close();
      await rm(folder, { recursive: true, force: true });
    },
  };
}
