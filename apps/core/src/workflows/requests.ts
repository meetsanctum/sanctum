import { runModes, workflowGraph } from "@meetsanctum/app-sdk";
import { z } from "zod";

const name = z.string().trim().min(1).max(120);
const id = z.string().min(1).max(64);

export const newWorkflow = z.strictObject({
  name,
  enabled: z.boolean().default(true),
  runMode: z.enum(runModes).default("single"),
  graph: workflowGraph,
});
export const workflowChanges = z.strictObject({
  id,
  name: name.optional(),
  enabled: z.boolean().optional(),
  runMode: z.enum(runModes).optional(),
  graph: workflowGraph.optional(),
});
export const workflowRef = z.strictObject({ id });
