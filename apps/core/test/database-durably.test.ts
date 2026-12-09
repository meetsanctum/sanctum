import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { createAppsOff } from "../src/app-host/off.js";
import { durably, openCoreDatabase } from "../src/database.js";
import { people } from "../src/people/schema.js";
import { createJobs } from "../src/workflows/jobs.js";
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

  it("turns an app off on the disk, so a power cut doesn't start it again", async () => {
    const db = await opened();
    const pragma = vi.spyOn(db.$client, "pragma");
    const off = createAppsOff(db);

    off.set("sanctum.example", true);

    expect(pragma).toHaveBeenCalledWith("synchronous = FULL");
    expect(off.isOff("sanctum.example")).toBe(true);
  });

  it("moves a job on on the disk before it runs, so a power cut can't run it twice", async () => {
    const db = await opened();
    const pragma = vi.spyOn(db.$client, "pragma");
    const jobs = createJobs(db, { host: {} as never, clock: {} as never });

    jobs.advance({
      id: "gone",
      when: { at: new Date().toISOString() },
      sunDay: null,
    } as never);

    expect(pragma).toHaveBeenCalledWith("synchronous = FULL");
  });
});
