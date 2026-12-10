import type { DeviceInfo } from "@meetsanctum/app-sdk";
import {
  agentConnectorProtocols,
  parseAgentSetupCode,
  type AgentSetupStarted,
  type AgentTokenCollected,
} from "@meetsanctum/auth-protocol";
import { eq } from "drizzle-orm";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { createAppsOff } from "../src/app-host/off.js";
import { authAgentSetups, authClients } from "../src/auth/schema.js";
import {
  durably,
  openCoreDatabase,
  type CoreDatabase,
} from "../src/database.js";
import { createCycles } from "../src/devices/cycles.js";
import { createDevices } from "../src/devices/devices.js";
import { devices as deviceTable } from "../src/devices/schema.js";
import { people } from "../src/people/schema.js";
import { corePieces } from "../src/workflows/core-pieces.js";
import { workflowTimers, workflows } from "../src/workflows/schema.js";
import { createTimers } from "../src/workflows/timers.js";
import { addPerson, invite } from "./invite-support.js";
import { approve, checked, device } from "./pairing-support.js";
import {
  claim,
  claimed,
  post,
  sharedClient,
  testCore,
  type TestCore,
} from "./support.js";
import { samplePackage, steps, trigger } from "./workflows-support.js";

async function opened() {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-core-"));
  const { db, close } = openCoreDatabase(folder);
  onTestFinished(async () => {
    close();
    await rm(folder, { recursive: true, force: true });
  });
  return db;
}

const normal = 1;
const full = 2;

// How many commits from here on waited for the disk.
function commitsOnDisk(core: TestCore) {
  const pragma = vi.spyOn(core.db.$client, "pragma");
  return () =>
    pragma.mock.calls.filter(([source]) => source === "synchronous = FULL")
      .length;
}

// Observe the stored value and synchronization mode after each real commit.
function committed<T>(db: CoreDatabase, read: () => T) {
  const commits: { level: unknown; inTransaction: boolean; value: T }[] = [];
  const transaction = db.transaction.bind(db);
  const spy = vi.spyOn(db, "transaction").mockImplementation((work, config) => {
    const result = transaction(work, config);
    commits.push({
      level: db.$client.pragma("synchronous", { simple: true }),
      inTransaction: db.$client.inTransaction,
      value: read(),
    });
    return result;
  });
  onTestFinished(() => spy.mockRestore());
  return commits;
}

async function dueTimer() {
  const db = await opened();
  const at = new Date("2026-10-26T12:00:00Z");
  const workflow = db
    .insert(workflows)
    .values({
      id: "daily",
      name: "Daily",
      enabled: true,
      runMode: "single",
      graph: steps(trigger("time", "time", { time: "13:00" })),
      version: 1,
      createdAt: at,
      updatedAt: at,
    })
    .returning()
    .get();
  const engine = { fire: vi.fn(), skip: vi.fn() };
  const timers = createTimers(db, {
    engine,
    clock: { now: () => at, timeZone: () => "UTC", sun: () => null },
    pieces: {
      find: () => ({
        app: null,
        kind: "trigger",
        id: "time",
        ...corePieces.trigger.time,
      }),
      parse: () => undefined,
      coreConfig: (node) => corePieces.trigger.time.config.parse(node.config),
    },
    mayRun: () => true,
    motion: { at: vi.fn() },
  });
  timers.set(workflow);
  const stored = () => db.select().from(workflowTimers).get();
  expect(stored()?.nextAt).toEqual(new Date("2026-10-26T13:00:00Z"));
  return { db, engine, timers, stored };
}

describe("the core's database on the disk", () => {
  it("commits without waiting for the disk once it's open", async () => {
    const db = await opened();

    expect(db.$client.pragma("synchronous", { simple: true })).toBe(normal);
    expect(db.$client.pragma("journal_mode", { simple: true })).toBe("wal");
  });

  it("waits for the disk inside durably(), and stops after it returns or throws", async () => {
    const db = await opened();
    const level = () => db.$client.pragma("synchronous", { simple: true });

    const during = durably(db, (tx) => {
      tx.insert(people)
        .values({
          id: "maya",
          name: "Maya",
          colour: "#c5cdac",
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .run();
      return level();
    });
    expect(during).toBe(full);
    expect(level()).toBe(normal);

    expect(() =>
      durably(db, () => {
        throw new Error("refused");
      }),
    ).toThrow("refused");
    expect(level()).toBe(normal);
    expect(db.select().from(people).all()).toHaveLength(1);
  });

  it("refuses durably() inside another transaction, which SQLite can't make durable", async () => {
    const db = await opened();

    expect(() => db.transaction(() => durably(db, () => 1))).toThrow(
      "durably() can't run inside another transaction",
    );
    expect(db.$client.pragma("synchronous", { simple: true })).toBe(normal);
  });

  it("joins another durably() it runs inside", async () => {
    const db = await opened();
    const level = () => db.$client.pragma("synchronous", { simple: true });

    expect(durably(db, () => durably(db, () => level()))).toBe(full);
    expect(level()).toBe(normal);
  });
});

describe("what the core keeps through a power cut", () => {
  it("claims the host on the disk, so nobody else can claim it after a power cut", async () => {
    const core = await testCore();
    const onDisk = commitsOnDisk(core);

    expect((await claim(core)).statusCode).toBe(200);

    expect(onDisk()).toBe(1);
  });

  it("signs a device out on the disk, but renames it without waiting", async () => {
    const core = await testCore();
    const { token } = await claimed(core);
    const tablet = sharedClient(core);
    const onDisk = commitsOnDisk(core);

    await post(
      core,
      "/api/auth/clients/rename",
      { id: tablet.id, name: "Hall tablet" },
      { token },
    );
    expect(onDisk()).toBe(0);

    const revoked = await post(
      core,
      "/api/auth/clients/revoke",
      { id: tablet.id },
      { token },
    );
    expect(revoked.statusCode).toBe(204);
    expect(onDisk()).toBe(1);
  });

  it("removes a person on the disk", async () => {
    const core = await testCore();
    const { token } = await claimed(core);
    const jonas = await addPerson(core, token, "Jonas");
    const onDisk = commitsOnDisk(core);

    const removed = await post(
      core,
      "/api/people/remove",
      { id: jonas.id },
      { token },
    );

    expect(removed.statusCode).toBe(204);
    expect(onDisk()).toBe(1);
  });

  it("makes and ends an invite on the disk", async () => {
    const core = await testCore();
    const { token } = await claimed(core);
    const jonas = await addPerson(core, token, "Jonas");
    const onDisk = commitsOnDisk(core);

    const made = await invite(core, token, jonas.id);
    expect(made.info).not.toBeNull();
    expect(onDisk()).toBe(1);

    const cancelled = await post(
      core,
      "/api/auth/invites/cancel",
      { personId: jonas.id, inviteId: made.info!.id },
      { token },
    );
    expect(cancelled.statusCode).toBe(204);
    expect(onDisk()).toBe(2);
  });

  it("hands a paired device its token from the disk", async () => {
    const core = await testCore();
    const { token } = await claimed(core);
    const shown = await device(core);
    const started = await checked(core, token, shown);
    const onDisk = commitsOnDisk(core);

    expect(
      (await approve(core, token, started, "Kitchen tablet")).statusCode,
    ).toBe(204);
    expect(onDisk()).toBe(1);
    expect((await shown.poll()).json().status).toBe("paired");
    expect(onDisk()).toBe(2);
  });

  it("takes something from AI agents on the disk", async () => {
    const core = await testCore();
    const { token } = await claimed(core);
    const onDisk = commitsOnDisk(core);

    const turned = await post(
      core,
      "/api/agents/can-use/area",
      { id: "devices.control:light", on: false },
      { token },
    );

    expect(turned.statusCode).toBeLessThan(300);
    expect(onDisk()).toBe(1);
  });

  it("commits an agent's first connection under FULL, then updates last seen without waiting", async () => {
    const core = await testCore();
    const { token } = await claimed(core);
    const started = await post(
      core,
      "/api/auth/agents/setup",
      { name: "Office agent" },
      { token },
    );
    expect(started.statusCode).toBe(200);
    const setup = started.json<AgentSetupStarted>();
    const collected = await post(core, "/api/auth/agents/collect", {
      setupId: setup.setupId,
      secret: parseAgentSetupCode(setup.code)!.secret,
      platform: "macos",
      protocol: agentConnectorProtocols.newest,
    });
    expect(collected.statusCode).toBe(200);
    const agent = collected.json<AgentTokenCollected>();
    const stored = () => ({
      connectedAt: core.db
        .select()
        .from(authAgentSetups)
        .where(eq(authAgentSetups.id, setup.setupId))
        .get()!.connectedAt,
      lastSeenAt: core.db
        .select()
        .from(authClients)
        .where(eq(authClients.id, agent.agent.id))
        .get()!.lastSeenAt,
    });
    expect(stored()).toEqual({ connectedAt: null, lastSeenAt: null });
    const commits = committed(core.db, stored);
    const onDisk = commitsOnDisk(core);
    const firstAt = core.now();

    expect(
      core.auth.clients.authenticate(agent.token, { recordAgentSeen: true }),
    ).toMatchObject({ scope: "agent" });

    expect(commits).toEqual([
      {
        level: full,
        inTransaction: false,
        value: { connectedAt: firstAt, lastSeenAt: firstAt },
      },
    ]);
    expect(onDisk()).toBe(1);
    core.advance(11 * 60_000);
    expect(
      core.auth.clients.authenticate(agent.token, { recordAgentSeen: true }),
    ).toMatchObject({ scope: "agent" });
    expect(stored()).toEqual({
      connectedAt: firstAt,
      lastSeenAt: core.now(),
    });
    expect(onDisk()).toBe(1);
    expect(core.db.$client.pragma("synchronous", { simple: true })).toBe(
      normal,
    );
  });

  it("keeps cycle bookkeeping without waiting for the disk, but commits state changes under FULL", async () => {
    const db = await opened();
    let at = new Date("2026-10-26T12:00:00Z");
    const id = "washer";
    db.insert(deviceTable)
      .values({
        id,
        driver: "sanctum.example",
        key: id,
        driverName: "Washer plug",
        availability: "online",
        createdAt: at,
        updatedAt: at,
      })
      .run();
    const device = {
      id,
      type: "washing-machine",
      availability: "online",
      capabilities: [
        { id: "power", kind: "switch", observed: { on: true } },
        { id: "meter", kind: "power", state: { power: 2 } },
      ],
    } as unknown as DeviceInfo;
    const cycles = createCycles(db, {
      devices: { get: () => device, changing: (_id, work) => work() },
      record: vi.fn(),
      now: () => at,
    });
    onTestFinished(() => cycles.close());
    const draw = (watts: number) => {
      device.capabilities[1]!.state = { power: watts };
      cycles.look(device);
    };
    const pragma = vi.spyOn(db.$client, "pragma");
    const onDisk = () =>
      pragma.mock.calls.filter(([source]) => source === "synchronous = FULL")
        .length;
    const stored = () =>
      db
        .select({ cycle: deviceTable.cycle })
        .from(deviceTable)
        .where(eq(deviceTable.id, id))
        .get()!.cycle;

    const advance = (ms: number) => {
      at = new Date(at.getTime() + ms);
    };
    draw(2);
    advance(5 * 60_000);
    draw(3);
    expect(stored()).toMatchObject({ state: "idle", standby: 2 });
    advance(6 * 60_000);
    draw(3);
    expect(stored()).toMatchObject({ state: "idle", standby: 3 });
    expect(onDisk()).toBe(0);

    draw(2000);
    expect(stored()?.above).toBe(at.toISOString());
    expect(onDisk()).toBe(0);
    at = new Date(at.getTime() + 60_000);
    draw(2000);
    expect(stored()?.state).toBe("running");
    expect(onDisk()).toBe(1);

    draw(1);
    expect(stored()?.below).toBe(at.toISOString());
    expect(onDisk()).toBe(1);
    const commits = committed(db, stored);
    at = new Date(at.getTime() + 5 * 60_000);
    draw(1);
    expect(commits).toContainEqual({
      level: full,
      inTransaction: false,
      value: expect.objectContaining({
        state: "finished",
        since: at.toISOString(),
      }),
    });
    expect(onDisk()).toBe(2);
    expect(db.$client.pragma("synchronous", { simple: true })).toBe(normal);
  });

  it("turns an app off on the disk, so a power cut doesn't start it again", async () => {
    const db = await opened();
    const pragma = vi.spyOn(db.$client, "pragma");
    const off = createAppsOff(db);

    off.set("sanctum.example", true);

    expect(pragma).toHaveBeenCalledWith("synchronous = FULL");
    expect(off.isOff("sanctum.example")).toBe(true);
  });

  it.each([
    {
      kind: "one-off",
      when: { at: "2026-10-26T12:05:00Z" },
      next: [],
    },
    {
      kind: "recurring",
      when: { every: 300 },
      next: [expect.objectContaining({ nextAt: "2026-10-26T12:10:00.000Z" })],
    },
  ])(
    "commits a $kind job's advancement under FULL before invoking it",
    async ({ when, next }) => {
      const core = await testCore({ apps: [samplePackage] });
      const running = vi.spyOn(core.apps, "isRunning").mockReturnValue(true);
      onTestFinished(() => running.mockRestore());
      const jobs = core.workflows.jobs;
      jobs.schedule("test.sample", {
        key: "tick",
        action: "sample.tick",
        input: {},
        when,
      });
      expect(jobs.list("test.sample")).toMatchObject([
        { nextAt: "2026-10-26T12:05:00.000Z" },
      ]);
      core.workflows.followTimeZone(core.now());
      const commits = committed(core.db, () => jobs.list("test.sample"));
      const invoked: (typeof commits)[] = [];
      const invoke = vi
        .spyOn(core.apps, "invoke")
        .mockImplementation(async () => {
          invoked.push([...commits]);
          return {};
        });
      onTestFinished(() => invoke.mockRestore());

      core.advance(5 * 60_000);
      core.workflows.tick();
      await core.workflows.settled();

      expect(invoked).toEqual([
        [{ level: full, inTransaction: false, value: next }],
      ]);
      expect(jobs.list("test.sample")).toEqual(next);
      expect(core.db.$client.pragma("synchronous", { simple: true })).toBe(
        normal,
      );
    },
  );

  it("commits a due workflow timer under FULL before firing it", async () => {
    const { db, engine, timers, stored } = await dueTimer();
    const commits = committed(db, stored);
    const fired: (typeof commits)[] = [];
    engine.fire.mockImplementation(() => fired.push([...commits]));

    timers.fire(new Date("2026-10-26T13:00:00Z"));

    expect(engine.fire).toHaveBeenCalledOnce();
    expect(fired).toEqual([
      [
        {
          level: full,
          inTransaction: false,
          value: expect.objectContaining({
            nextAt: new Date("2026-10-27T13:00:00Z"),
            lastDailyDay: Date.parse("2026-10-26T00:00:00Z"),
          }),
        },
      ],
    ]);
    expect(db.$client.pragma("synchronous", { simple: true })).toBe(normal);
  });

  it("does not fire a workflow timer if its advancement fails", async () => {
    const { db, engine, timers, stored } = await dueTimer();
    const before = stored();
    db.$client.exec(`
      CREATE TRIGGER refuse_advancement BEFORE UPDATE ON workflow_timers
      BEGIN SELECT RAISE(ABORT, 'The timer could not advance'); END;
    `);

    expect(() => timers.fire(new Date("2026-10-26T13:00:00Z"))).toThrow(
      "The timer could not advance",
    );

    expect(engine.fire).not.toHaveBeenCalled();
    expect(engine.skip).not.toHaveBeenCalled();
    expect(stored()).toEqual(before);
    expect(db.$client.inTransaction).toBe(false);
    expect(db.$client.pragma("synchronous", { simple: true })).toBe(normal);
  });

  it("commits a new device under FULL before publishing its ID, and repeats under NORMAL", async () => {
    const core = await testCore();
    const devices = createDevices(core.db, {
      gate: core.gate,
      places: core.places,
      activity: core.activity,
      deliver: async () => {},
      onChange: (change) => {
        published.push({ id: change.id, commits: [...commits] });
      },
    });
    onTestFinished(() => devices.close());
    const commits = committed(core.db, () => devices.list());
    const onDisk = commitsOnDisk(core);
    const published: { id: string; commits: typeof commits }[] = [];
    const registration = {
      key: "lamp",
      name: "Lamp",
      type: "light",
      capabilities: [{ id: "light", kind: "light" }],
    };

    const { id } = devices.register("sanctum.example", registration);

    expect(onDisk()).toBe(1);
    expect(published).toEqual([
      {
        id,
        commits: [
          {
            level: full,
            inTransaction: false,
            value: [expect.objectContaining({ id, driverName: "Lamp" })],
          },
        ],
      },
    ]);
    commits.length = 0;
    published.length = 0;

    expect(
      devices.register("sanctum.example", {
        ...registration,
        name: "Desk lamp",
      }),
    ).toEqual({ id });

    expect(onDisk()).toBe(1);
    expect(published).toEqual([
      {
        id,
        commits: [
          {
            level: normal,
            inTransaction: false,
            value: [expect.objectContaining({ id, driverName: "Desk lamp" })],
          },
        ],
      },
    ]);
    expect(core.db.$client.pragma("synchronous", { simple: true })).toBe(
      normal,
    );
  });
});
