import type { WorkflowGraph } from "@meetsanctum/app-sdk";
import { eq } from "drizzle-orm";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { openCoreDatabase } from "../src/database.js";
import { workflows } from "../src/workflows/schema.js";
import { carryOverThermostatActions } from "../src/workflows/thermostat-carry-over.js";

// Automations saved on a thermostat's `heating`, before the kind's version
// 2 said what one does as `action` (workflows/thermostat-carry-over.ts).

const before: WorkflowGraph = {
  version: 1,
  nodes: [
    {
      id: "starts",
      kind: "trigger",
      piece: "device",
      config: {
        device: "radiator",
        capability: "thermostat",
        kind: "thermostat",
        field: "heating",
        operator: "is_on",
        fromKnown: true,
      },
    },
    {
      id: "stopped",
      kind: "condition",
      piece: "device",
      config: { device: "radiator", field: "heating", operator: "is_off" },
    },
    {
      id: "lamp",
      kind: "condition",
      piece: "device",
      config: { device: "lamp", field: "on", operator: "is_on" },
    },
    {
      id: "off",
      kind: "step",
      piece: "device",
      config: { device: "radiator", command: { mode: "off" } },
    },
  ],
  edges: [
    { from: "starts", to: "stopped" },
    { from: "stopped", to: "lamp" },
    { from: "lamp", to: "off" },
  ],
};

async function saved(graph: WorkflowGraph) {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-carry-over-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const { db, close } = openCoreDatabase(folder);
  onTestFinished(close);
  const at = new Date("2026-12-01T12:00:00Z");
  db.insert(workflows)
    .values({
      id: "radiator-watch",
      name: "Radiator watch",
      enabled: true,
      runMode: "single",
      graph,
      version: 3,
      createdBy: null,
      app: null,
      appKey: null,
      createdAt: at,
      updatedAt: at,
    })
    .run();
  const row = () =>
    db
      .select()
      .from(workflows)
      .where(eq(workflows.id, "radiator-watch"))
      .get()!;
  return { db, row };
}

describe("a workflow saved on a thermostat's heating", () => {
  it("reads its action instead, once, leaving everything else", async () => {
    const { db, row } = await saved(before);

    expect(carryOverThermostatActions(db)).toBe(1);
    const { graph, version } = row();
    expect(version).toBe(4);
    expect(graph.nodes.map((node) => node.config)).toEqual([
      {
        device: "radiator",
        capability: "thermostat",
        kind: "thermostat",
        field: "action",
        operator: "equals",
        value: "heating",
        fromKnown: true,
      },
      {
        device: "radiator",
        field: "action",
        operator: "not_equals",
        value: "heating",
      },
      before.nodes[2]!.config,
      before.nodes[3]!.config,
    ]);
    expect(graph.edges).toEqual(before.edges);

    expect(carryOverThermostatActions(db)).toBe(0);
    expect(row().version).toBe(4);
  });
});
