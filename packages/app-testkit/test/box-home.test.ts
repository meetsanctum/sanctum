import { expect, it } from "vitest";

import { emptyHome } from "../src/box.js";

it("returns a job with normalized scheduling options", async () => {
  const home = emptyHome();
  expect(
    await home.scheduleJob!({
      key: "daily",
      action: "sanctum.example.run",
      input: { value: 1 },
      when: { every: 60 },
      fresh: true,
    }),
  ).toEqual({
    key: "daily",
    action: "sanctum.example.run",
    input: { value: 1 },
    when: { every: 60, offset: 0 },
    nextAt: null,
  });
});

it("returns a workflow with defaults and its app's key", async () => {
  const home = emptyHome();
  const workflow = await home.putWorkflow!({
    key: "daily",
    name: "Daily",
    graph: { nodes: [], edges: [] },
  });
  expect(workflow).toEqual({
    id: "daily",
    name: "Daily",
    enabled: true,
    runMode: "single",
    graph: { version: 1, nodes: [], edges: [] },
    version: 1,
    createdBy: null,
    app: null,
    appKey: "daily",
    problems: [],
    warnings: [],
    suspended: [],
    lastRun: null,
    nextRun: null,
    createdAt: expect.any(String),
    updatedAt: expect.any(String),
  });
  expect(Number.isFinite(Date.parse(workflow.createdAt))).toBe(true);
});
