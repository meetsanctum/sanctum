import type { AiCanUse, Language } from "@meetsanctum/app-sdk";
import type { CallToolResult, Tool } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { AgentCaller } from "../app-host/gate.js";
import { invalidInput, toolError } from "./answers.js";
import { areaTitle } from "./overview.js";
import { pagesIn } from "./page-words.js";

// What each of the core's own tools is (core-tools.ts, announce-tool.ts):
// how it's listed, whether what it needs is switched on, and how it runs.

// Who lists the tools: an MCP client, or an assistant app acting within a
// turn, for which some tools take less.
export type Listing = { assistant: boolean };

export type CoreTool = {
  /** As listed, from what's switched on now. */
  tool: (canUse: AiCanUse, listing: Listing) => Tool;
  /** Whether it's listed: what it needs is on. */
  usable: (canUse: AiCanUse) => boolean;
  /** Whether a call may run when listing also requires a device. */
  callable?: (canUse: AiCanUse) => boolean;
  /** Why it can't be used, when it's called anyway. */
  refusal: (canUse: AiCanUse) => Refused;
  run: (
    agent: AgentCaller,
    input: Record<string, unknown>,
    canUse: AiCanUse,
  ) => Promise<CallToolResult>;
};

export const isOn = (canUse: AiCanUse, area: string) =>
  canUse.areas.some((each) => each.id === area && each.on);

// A refusal of what's switched off, or isn't for AI agents, with the areas
// behind it, which the activity log names.
export class Refused extends Error {
  constructor(
    readonly answer: CallToolResult,
    readonly items: readonly string[],
  ) {
    super("refused");
  }
}

/** What's switched off, named in the home's language as people see it. */
export function areasOff(areas: readonly string[], language: Language) {
  const titles = areas
    .map((area) => `“${areaTitle(area, language)}”`)
    .join(" and ");
  const are = areas.length > 1 ? "are" : "is";
  return new Refused(
    toolError(
      { code: "areas_off", areas: [...areas] },
      `${titles} ${are} switched off for AI agents in ${pagesIn(language).canUse}.`,
    ),
    areas,
  );
}

export const inputSchemaOf = (schema: z.ZodType): Tool["inputSchema"] => {
  const json = z.toJSONSchema(schema, { io: "input" }) as Record<
    string,
    unknown
  >;
  delete json.$schema;
  return { ...json, type: "object" };
};

// A value sent as JSON text where the tool takes an object or a list, as
// some models send nested input: what the text holds, top-level values only.
function unquoted(input: Record<string, unknown>) {
  let changed = false;
  const read = Object.fromEntries(
    Object.entries(input).map(([key, value]) => {
      if (typeof value !== "string" || !/^\s*[[{]/u.test(value)) {
        return [key, value];
      }
      try {
        const held = JSON.parse(value) as unknown;
        if (typeof held !== "object" || held === null) return [key, value];
        changed = true;
        return [key, held];
      } catch {
        return [key, value];
      }
    }),
  );
  return changed ? read : null;
}

/**
 * A tool's input as its schema reads it, or the error that says what was
 * wrong. Input that passes only once its JSON text is read as what it holds
 * is taken: it passes the same schema, so nothing more gets through.
 */
export function readInput<T>(
  schema: z.ZodType<T>,
  input: unknown,
): { ok: true; data: T } | { ok: false; answer: CallToolResult } {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const read =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? unquoted(input as Record<string, unknown>)
      : null;
  if (read) {
    const again = schema.safeParse(read);
    if (again.success) return { ok: true, data: again.data };
    return { ok: false, answer: invalidInput(again.error) };
  }
  return { ok: false, answer: invalidInput(parsed.error) };
}
