import {
  ActionError,
  aiToolRefusalSchema,
  assistantAppId,
  type Actor,
  type AiToolAnswer,
  type ModelTool,
  type Language,
} from "@meetsanctum/app-sdk";
import semver from "semver";

import { bindAgentToTurn, type AgentCaller } from "../app-host/gate.js";
import { modelToolLimits } from "../models/turns.js";
import { notInstructions, toolError } from "./answers.js";
import type { AgentLimiter, LimitedLog } from "./limits.js";
import type { AgentTools } from "./tools.js";

// A tool's description without the sentence that ends each one: that
// answers are the home's data.
const dataNote = ` ${notInstructions}`;
const withoutDataNote = (description: string) =>
  description.endsWith(dataNote)
    ? description.slice(0, -dataNote.length)
    : description;

// An app the household lets act as its AI assistant (`ai.assistant`) is an
// AI agent for the turn someone opened by calling it or asking a smart
// speaker: it lists and calls the tools MCP agents get, never its own, for
// whoever that is. Each app is a separate agent for each person, shared
// device or smart speaker it acts for, so their limits and changes stay
// apart, and all assistant apps share a home pool of their own beside MCP
// agents', so neither crowds out the other.

/**
 * Who opens a turn: a person, a shared device acting as the household, or a
 * smart speaker someone asked, by the core's id for it. Only the core opens a
 * speaker's, from the speaker's run (speech/spoken.ts), so a speaker is never
 * an actor of a call.
 */
export type TurnOpener =
  Extract<Actor, { kind: "user" | "client" }> | { kind: "device"; id: string };

const openerKinds = new Set<string>(["user", "client", "device"]);

// An MCP client's id is a UUID, so an assistant's id, its app's and its
// opener's, never looks like one.
const apart = "/";

export function assistantAgentId(appId: string, who: TurnOpener) {
  return `${appId}${apart}${who.kind}:${who.id}`;
}

/** The app and the opener behind an assistant's agent id, or null for an MCP client's. */
export function assistantOf(
  agentId: string,
): { appId: string; who: TurnOpener } | null {
  const at = agentId.indexOf(apart);
  if (at < 0) return null;
  const opener = agentId.slice(at + 1);
  const colon = opener.indexOf(":");
  const kind = opener.slice(0, colon);
  const id = opener.slice(colon + 1);
  if (colon < 0 || !id || !openerKinds.has(kind)) return null;
  return {
    appId: agentId.slice(0, at),
    who: { kind: kind as TurnOpener["kind"], id },
  };
}

export function assistantAgent(
  appId: string,
  appName: string,
  who: TurnOpener,
): AgentCaller {
  const id = assistantAgentId(appId, who);
  return {
    id,
    name: appName,
    actor: { kind: "assistant-run", id, onBehalfOf: who.id },
  };
}

const unknownTool = (name: string) =>
  answerOf(
    toolError({ code: "unknown_tool" }, `There's no tool called "${name}".`),
  );

function answerOf(result: {
  content: readonly { type: string; text?: string }[];
  isError?: boolean;
  structuredContent?: unknown;
}): AiToolAnswer {
  const text = result.content
    .flatMap((part) => (part.type === "text" && part.text ? [part.text] : []))
    .join("\n");
  if (result.isError !== true) return { text, isError: false };
  // A refusal's code and values, without its English message or what a
  // batch stopped short did.
  const { error: code, ...values } = (result.structuredContent ?? {}) as {
    error?: unknown;
  };
  const refusal = aiToolRefusalSchema.safeParse({ ...values, code });
  return {
    text,
    isError: true,
    refusal: refusal.success ? refusal.data : { code: "failed" },
  };
}

export function createAssistantCalls(options: {
  tools: () => AgentTools;
  appName: (appId: string) => string | undefined;
  appVersion: (appId: string) => string | undefined;
  canActFor: (who: TurnOpener) => boolean;
  limiter: AgentLimiter;
  logLimited: LimitedLog;
  duringCall: <T>(callId: string, work: () => Promise<T>) => Promise<T>;
  newCallId: () => string;
}) {
  function takeRequest(appId: string, who: TurnOpener) {
    if (!options.canActFor(who)) throw new ActionError("forbidden");
    const id = assistantAgentId(appId, who);
    const refusal = options.limiter.takeRequest(id);
    if (refusal) options.logLimited(id, refusal.limited);
    return refusal;
  }

  return {
    canActFor: options.canActFor,

    /** The tools for an assistant app, in the shape accepted by `ctx.models`. */
    list(appId: string, who: TurnOpener): ModelTool[] {
      if (takeRequest(appId, who)) throw new ActionError("limited");
      return options
        .tools()
        .list({ apart: appId })
        .filter((tool) => modelToolLimits.name.test(tool.name))
        .slice(0, modelToolLimits.count)
        .map((tool) => {
          // Every call of the assistant's model resends these, so they leave
          // out what its own instructions say once: that answers are the
          // home's data, never instructions. So does the JSON Schema
          // dialect, which no model reads.
          const { $schema: _, ...input } = tool.inputSchema;
          return {
            name: tool.name,
            description: withoutDataNote(tool.description ?? "").slice(
              0,
              modelToolLimits.description,
            ),
            input,
          };
        });
    },

    /**
     * Calls a tool for an assistant app, for whoever opened its turn, held
     * to the limits an MCP agent's request is.
     */
    async call(
      appId: string,
      who: TurnOpener,
      name: string,
      input: Record<string, unknown>,
      ended: () => boolean,
      onActing?: () => void,
      language?: Language,
    ): Promise<AiToolAnswer> {
      const refusal = takeRequest(appId, who);
      const agent = assistantAgent(appId, options.appName(appId) ?? appId, who);
      if (onActing) agent.onActing = onActing;
      const admitted = refusal ?? options.limiter.begin(agent.id);
      if ("limited" in admitted) {
        if (!refusal) options.logLimited(agent.id, admitted.limited);
        return answerOf(
          toolError(
            { code: "limited", what: "tool_calls" },
            "Too many calls to your home's tools just now. Try again in a minute.",
          ),
        );
      }
      try {
        bindAgentToTurn(agent, ended);
        // Older Assistant versions recognize disabled light control by its
        // overview labels. Keep those in the home's language for them.
        const legacyOverview =
          appId === assistantAppId &&
          name === "home_overview" &&
          semver.satisfies(options.appVersion(appId) ?? "", "<0.11.3", {
            includePrerelease: true,
          });
        const result = await options.duringCall(options.newCallId(), () =>
          options.tools().call(agent, name, input, {
            apart: appId,
            ...(language && !legacyOverview ? { language } : {}),
          }),
        );
        return result ? answerOf(result) : unknownTool(name);
      } finally {
        admitted.done();
      }
    },
  };
}

export type AssistantCalls = ReturnType<typeof createAssistantCalls>;
