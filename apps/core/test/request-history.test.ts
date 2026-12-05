import { activityReadPermission } from "@meetsanctum/app-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";

import { createAgentsCanUse } from "../src/agents/can-use.js";
import { createRequestHistory } from "../src/app-host/request-history.js";
import { openCoreDatabase } from "../src/database.js";

it("keeps the model history key across restarts and replaces it on revocation", async () => {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-request-history-"));
  const first = openCoreDatabase(folder);
  let current = first;
  onTestFinished(async () => {
    current.close();
    await rm(folder, { recursive: true, force: true });
  });
  const history = createRequestHistory(first.db);
  const before = history.key();
  expect(before).toEqual(expect.any(String));
  expect(createRequestHistory(first.db).key()).toBe(before);
  first.close();
  current = openCoreDatabase(folder);
  const restarted = createRequestHistory(current.db);
  expect(restarted.key()).toBe(before);
  restarted.revoke();
  const after = restarted.key();
  expect(after).not.toBe(before);
  current.close();
  current = openCoreDatabase(folder);
  expect(createRequestHistory(current.db).key()).toBe(after);
});

it("commits access revocation and history invalidation together", async () => {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-request-history-"));
  const opened = openCoreDatabase(folder);
  onTestFinished(async () => {
    opened.close();
    await rm(folder, { recursive: true, force: true });
  });
  const history = createRequestHistory(opened.db);
  const access = createAgentsCanUse(opened.db, {
    apps: () => [],
    record: () => "activity",
    onRevoked: () => history.revoke(),
  });
  const by = { clientId: "tablet" };
  access.setArea(activityReadPermission, true, by);
  const before = history.key();
  opened.db.$client.exec(`
    CREATE TRIGGER refuse_history_change BEFORE UPDATE ON request_history
    BEGIN SELECT RAISE(ABORT, 'The disk is full'); END;
  `);
  expect(() => access.setArea(activityReadPermission, false, by)).toThrow(
    "The disk is full",
  );
  expect(access.areaOn(activityReadPermission)).toBe(true);
  expect(history.key()).toBe(before);
  opened.db.$client.exec("DROP TRIGGER refuse_history_change");
  access.setArea(activityReadPermission, false, by);
  expect(access.areaOn(activityReadPermission)).toBe(false);
  const after = history.key();
  expect(after).not.toBe(before);
  access.setArea(activityReadPermission, true, by);
  expect(history.key()).toBe(after);
});
