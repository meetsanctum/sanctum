import type {
  AiToolRefusal,
  AiToolAnswer,
  Availability,
  RequestContext,
} from "@meetsanctum/app-sdk";

// The tools every AI agent gets, as the Assistant calls them, and what it
// reads of their answers.

/**
 * Where the core decides what AI agents may use: the Settings page that
 * switches its own areas, which home_overview names when one is off.
 */
export const agentsPage = "Settings, What AI Agents Can Use";

// What home_overview answers that the Assistant reads.
export type Overview = {
  floors: { id: string; name: string }[];
  rooms: { id: string; name: string; floorId?: string | null }[];
  devices: {
    id: string;
    name: string;
    roomId: string | null;
    availability: Availability;
    capabilities: { id: string; kind: string; features?: unknown }[];
  }[];
  notAllowed: { title: string; where: string }[];
};

// A tool's answer, read: its JSON, or why it refused.
export type ToolFailure = { ok: false; refusal: AiToolRefusal };
export type ToolResult = { ok: true; value: unknown } | ToolFailure;

export type LightAnswer = { name: string; result: string; why?: string };

/** Even a refused batch can report commands it already sent. */
export function lightResults(answer: AiToolAnswer): LightAnswer[] {
  try {
    const value = JSON.parse(answer.text) as { lights?: LightAnswer[] } | null;
    return Array.isArray(value?.lights) ? value.lights : [];
  } catch {
    return [];
  }
}

export async function callTool(
  ctx: RequestContext,
  name: "home_overview" | "lights" | "restore" | "entities" | "run",
  input: Record<string, unknown>,
): Promise<ToolResult> {
  const answer = await ctx.ai.call(name, input);
  if (answer.isError) {
    try {
      // A batch interrupted by the command limit still has outcomes.
      const value = JSON.parse(answer.text) as Record<string, unknown> | null;
      const field = name === "restore" ? "changed" : "lights";
      if (
        (name === "lights" || name === "restore") &&
        Array.isArray(value?.[field])
      ) {
        return { ok: true, value };
      }
    } catch {
      // A refusal is one sentence, not JSON.
    }
    return { ok: false, refusal: answer.refusal ?? { code: "failed" } };
  }
  return { ok: true, value: JSON.parse(answer.text) as unknown };
}
