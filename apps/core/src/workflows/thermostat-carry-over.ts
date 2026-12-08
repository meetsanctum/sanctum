import type { WorkflowGraph, WorkflowNode } from "@meetsanctum/app-sdk";
import { eq } from "drizzle-orm";

import type { CoreDatabase } from "../database.js";
import { workflows } from "./schema.js";

// Thermostats said whether they heated as `heating`, true or false, until
// the kind's version 2 said what they do as `action`: heating, cooling or
// idle. A device trigger or condition saved on `heating` reads a field no
// thermostat has any more, so it would never fire or pass. Each start
// carries those over to `action`, as the same trigger or condition reads
// it now; once none is left it changes nothing.

function carriedOver(node: WorkflowNode): WorkflowNode | null {
  if (node.app !== undefined || node.piece !== "device") return null;
  if (node.kind !== "trigger" && node.kind !== "condition") return null;
  const { field, operator, value, ...rest } = node.config;
  if (field !== "heating" && field !== "state.heating") return null;
  const heating =
    operator === "is_on"
      ? true
      : operator === "is_off"
        ? false
        : operator === "equals" && typeof value === "boolean"
          ? value
          : undefined;
  if (heating === undefined) return null;
  return {
    ...node,
    config: {
      ...rest,
      field: "action",
      operator: heating ? "equals" : "not_equals",
      value: "heating",
    },
  };
}

/** The graph with its thermostat nodes carried over, or null if none. */
export function withThermostatActions(
  graph: WorkflowGraph,
): WorkflowGraph | null {
  let changed = false;
  const nodes = graph.nodes.map((node) => {
    const now = carriedOver(node);
    if (!now) return node;
    changed = true;
    return now;
  });
  return changed ? { ...graph, nodes } : null;
}

/** Carries every saved workflow's thermostat nodes over; how many changed. */
export function carryOverThermostatActions(db: CoreDatabase): number {
  return db.transaction(() => {
    let count = 0;
    for (const row of db.select().from(workflows).all()) {
      const graph = withThermostatActions(row.graph);
      if (!graph) continue;
      db.update(workflows)
        .set({ graph, version: row.version + 1 })
        .where(eq(workflows.id, row.id))
        .run();
      count += 1;
    }
    return count;
  });
}
