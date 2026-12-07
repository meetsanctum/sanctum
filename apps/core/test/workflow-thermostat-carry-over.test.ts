import type { WorkflowGraph } from "@meetsanctum/app-sdk";
import { eq } from "drizzle-orm";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { openCoreDatabase } from "../src/database.js";
import { devices } from "../src/devices/schema.js";
import {
  changeFires,
  statePasses,
  type StatePredicate,
} from "../src/workflows/graph.js";
import { workflows } from "../src/workflows/schema.js";
import {
  carryOverThermostatActions,
  withThermostatActions,
} from "../src/workflows/thermostat-carry-over.js";
import { testCore } from "./support.js";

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
  return { db, row, folder };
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

  it.each(["heating", "state.heating"])(
    "keeps boolean predicates on %s working as triggers and conditions",
    (field) => {
      for (const heating of [true, false]) {
        for (const operator of [heating ? "is_on" : "is_off", "equals"]) {
          const graph: WorkflowGraph = {
            version: 1,
            nodes: (["trigger", "condition"] as const).map((kind, index) => ({
              id: String(index),
              kind,
              piece: "device",
              config: {
                field,
                operator,
                value: heating,
                ...(kind === "trigger" ? { fromKnown: true } : {}),
              },
            })),
            edges: [],
          };
          const converted = withThermostatActions(graph)!;
          const trigger = converted.nodes[0]!.config as StatePredicate;
          const condition = converted.nodes[1]!.config as StatePredicate;
          const matching = heating ? "heating" : "idle";
          const other = heating ? "idle" : "heating";
          expect(
            changeFires(trigger, { action: other }, { action: matching }),
          ).toBe(true);
          expect(
            changeFires(trigger, { action: matching }, { action: other }),
          ).toBe(false);
          expect(statePasses(condition, { action: matching })).toBe(true);
          expect(statePasses(condition, { action: other })).toBe(false);
          expect(withThermostatActions(converted)).toBeNull();
        }
      }
    },
  );

  it("leaves app predicates and non-boolean equality alone", () => {
    const graph: WorkflowGraph = {
      ...before,
      nodes: [
        { ...before.nodes[0]!, app: "sanctum.example" },
        {
          ...before.nodes[1]!,
          config: { field: "heating", operator: "equals", value: "true" },
        },
      ],
    };
    expect(withThermostatActions(graph)).toBeNull();
  });

  it("requires known activity for a carried-over negative condition", async () => {
    const { db, folder } = await saved({
      version: 1,
      nodes: [
        { id: "hand", kind: "trigger", piece: "manual", config: {} },
        before.nodes[1]!,
        {
          id: "lights",
          kind: "step",
          piece: "lights",
          config: { place: { kind: "home" }, to: "on" },
        },
      ],
      edges: [
        { from: "hand", to: "stopped" },
        { from: "stopped", to: "lights" },
      ],
    });
    const at = new Date("2026-12-01T12:00:00Z");
    db.insert(devices)
      .values({
        id: "radiator",
        driver: "sanctum.example",
        key: "one",
        driverName: "Radiator",
        availability: "online",
        createdAt: at,
        updatedAt: at,
      })
      .run();
    const core = await testCore({ dataDir: folder });
    core.devices.register("sanctum.example", {
      key: "one",
      name: "Radiator",
      type: "thermostat",
      capabilities: [
        {
          id: "thermostat",
          kind: "thermostat",
          features: {
            modes: ["off", "heat", "cool"],
            heat: { min: 7, max: 30, step: 0.5 },
            cool: { min: 16, max: 32, step: 0.5 },
          },
        },
      ],
    });
    for (const action of [null, "heating", "idle", "cooling"] as const) {
      core.devices.report("sanctum.example", {
        key: "one",
        states: {
          thermostat: {
            mode: "heat",
            temperature: null,
            heatTarget: 20,
            coolTarget: 24,
            action,
          },
        },
      });
      const run = core.workflows.runByHand(
        { clientId: "tablet" },
        { id: "radiator-watch" },
      );
      await core.workflows.settled();
      expect(
        core.workflows
          .run(run.id)!
          .steps.some(
            (step) => step.node === "lights" && step.status === "succeeded",
          ),
        String(action),
      ).toBe(action === "idle" || action === "cooling");
    }
  });
});
