import type {
  AiToolRefusal,
  Availability,
  RequestContext,
} from "@meetsanctum/app-sdk";

// The tools every AI agent gets, as the Assistant calls them, and what it
// reads of their answers.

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
  // An area of the core's by its id, which cores before it named only by
  // its title and page.
  notAllowed: {
    title: string;
    area?: string;
    where: string;
    localized?: { title: string; where: string };
    needs?: string[];
    blockedBy?: { title: string; where: string }[];
  }[];
};

// A tool's answer, read: its JSON, or why it refused.
export type ToolFailure = { ok: false; refusal: AiToolRefusal };
export type ToolResult = { ok: true; value: unknown } | ToolFailure;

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
