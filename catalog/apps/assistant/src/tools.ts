import type {
  AiToolAnswer,
  AiToolRefusal,
  Availability,
  RequestContext,
} from "@meetsanctum/app-sdk";

// The tools every AI agent gets, as the Assistant calls them, and what it
// reads of their answers.

// What home_overview answers that the Assistant reads.
export type Overview = {
  /** The home's settings, which cores before it may leave out. */
  home?: { temperatureUnit?: string };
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
  notAllowed: { title: string; area?: string; where: string }[];
};

// A tool's answer, read: its JSON, or why it refused.
export type ToolFailure = { ok: false; refusal: AiToolRefusal };
export type ToolResult = { ok: true; value: unknown } | ToolFailure;

/** A refusal the model can put right in its next call. */
export function isRecoverableRefusal(answer: AiToolAnswer): boolean {
  return (
    answer.isError &&
    [
      "invalid_input",
      "unknown_tool",
      "not_found",
      "needs_confirmation",
    ].includes(answer.refusal?.code ?? "")
  );
}

export async function callTool(
  ctx: RequestContext,
  name: "home_overview" | "lights" | "entities" | "run",
  input: Record<string, unknown>,
): Promise<ToolResult> {
  const answer = await ctx.ai.call(name, input);
  if (answer.isError) {
    try {
      // A batch interrupted by the command limit still has outcomes.
      const value = JSON.parse(answer.text) as Record<string, unknown> | null;
      if (name === "lights" && Array.isArray(value?.lights)) {
        return { ok: true, value };
      }
    } catch {
      // A refusal is one sentence, not JSON.
    }
    return { ok: false, refusal: answer.refusal ?? { code: "failed" } };
  }
  return { ok: true, value: JSON.parse(answer.text) as unknown };
}
