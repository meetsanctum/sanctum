import type {
  AiToolRefusal,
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

/**
 * Whether what an offer's refusal needs is switched on in Settings' page
 * for AI agents, as one of the core's areas is off, rather than in the
 * app's settings.
 */
export const switchedInAgents = (
  refusal: Extract<AiToolRefusal, { code: "offer_off" | "offer_needs" }>,
) => refusal.code === "offer_needs" && refusal.areas.length > 0;

/**
 * Where a refusal says to switch what's off on: the app's settings, or
 * Settings' page for AI agents. Null when it isn't about a switch.
 */
export function switchedIn(refusal: AiToolRefusal): "app" | "agents" | null {
  switch (refusal.code) {
    case "areas_off":
      return "agents";
    case "offer_off":
    case "offer_needs":
      return switchedInAgents(refusal) ? "agents" : "app";
    default:
      return null;
  }
}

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
