import {
  capabilityOf,
  announcePermission,
  controlPermission,
  householdTiers,
  type ActionDefinition,
  type Actor,
  type CapabilityKind,
} from "@meetsanctum/app-sdk";

import type { Principal } from "../auth/clients.js";
import type { People } from "../people/people.js";
import { ActionCallError } from "./errors.js";

// The permission gate: turns the principal behind a request into the actor
// an action runs as, and refuses what that actor may not do. There are no
// roles or permissions between people: every person and every shared client
// may do everything. What runs with no person behind it, and what an AI
// agent runs, is held to the everyday tiers. Device commands pass the same
// gate, with their capability's tier.

// What the gate weighs: an action, or a device capability's commands, which
// name the area of the core's that AI agents need switched on for them
// (agents/can-use.ts).
export type Rule = Pick<ActionDefinition, "tier"> & { agentArea?: string };

/**
 * The AI agent behind a call, whatever it reaches the core through: its id,
 * which the limits and the activity log key on, its name, and the actor
 * its calls run as. Changes from Assistant requests stay on their device.
 */
export type AgentCaller = {
  id: string;
  name: string;
  actor: Extract<Actor, { kind: "assistant-run" }>;
  requestClientId?: string;
  onActing?: () => void;
};

// The turn belongs to this delegated actor, even when another turn uses the
// same agent id. Keep it off the actor sent to apps and stored in the log.
const turnEndChecks = new WeakMap<AgentCaller["actor"], () => boolean>();

export function bindAgentToTurn(agent: AgentCaller, ended: () => boolean) {
  turnEndChecks.set(agent.actor, ended);
}

/** Who is behind a call: a client's principal, or an AI agent. */
export type Caller = Principal | AgentCaller;

export const isAgentCaller = (caller: Caller): caller is AgentCaller =>
  "actor" in caller;

/** An MCP client acts as itself, on behalf of whoever added it. */
export function agentOf(
  principal: Extract<Principal, { scope: "agent" }>,
): AgentCaller {
  return {
    id: principal.client.id,
    name: principal.client.name,
    actor: {
      kind: "assistant-run",
      id: principal.client.id,
      onBehalfOf: principal.addedBy.id,
    },
  };
}

export function deviceCommandRule(kind: CapabilityKind): Rule {
  return { tier: capabilityOf(kind).tier, agentArea: controlPermission(kind) };
}

/**
 * Speaking on a smart speaker: an AI agent needs "Speak on your smart
 * speakers", not the area that mutes its microphones.
 */
export const announceRule: Rule = {
  tier: "write",
  agentArea: announcePermission,
};

export function createGate(
  people: People,
  // Whether an AI agent's client is still there, unrevoked.
  isActiveAgent: (id: string) => boolean,
  // Whether the household lets AI agents use one of the core's areas.
  agentAreaOn: (area: string) => boolean,
) {
  // Refuses what an actor may not do, taking a person to be in the household
  // still.
  function weigh(actor: Actor, rule: Rule) {
    switch (actor.kind) {
      // A shared client acts as the household, never as a person, and there
      // is nothing between people.
      case "client":
      case "user":
        return;
      // An app acting on its own, from its lifecycle hooks and jobs, a
      // workflow, which acts for the household whoever made it, and an AI
      // agent, which may run when nobody watches, do the everyday things;
      // the rest needs a person's approval.
      case "app":
      case "workflow":
      case "assistant-run":
        if (!householdTiers.includes(rule.tier)) {
          throw new ActionCallError("needs_approval");
        }
        if (
          actor.kind === "assistant-run" &&
          rule.agentArea !== undefined &&
          !agentAreaOn(rule.agentArea)
        ) {
          throw new ActionCallError("forbidden");
        }
        return;
      // Any other actor is refused.
      default:
        throw new ActionCallError("forbidden");
    }
  }

  function requireActiveAgent(actor: AgentCaller["actor"]) {
    if (turnEndChecks.get(actor)?.() || !isActiveAgent(actor.id)) {
      throw new ActionCallError("forbidden");
    }
  }

  // Refuses what an actor may not do.
  function permit(actor: Actor, rule: Rule) {
    // Someone removed from the household is refused at once, and so is an
    // agent removed, or gone with whoever added it, while its work was under
    // way.
    if (actor.kind === "user" && !people.get(actor.id)) {
      throw new ActionCallError("forbidden");
    }
    if (actor.kind === "assistant-run") requireActiveAgent(actor);
    weigh(actor, rule);
  }

  // The actor a principal acts as.
  function actorOf(principal: Principal): Actor {
    if (principal.scope === "agent") return agentOf(principal).actor;
    // Widget tokens read widget data and nothing else.
    if (principal.scope !== "full") {
      throw new ActionCallError("forbidden");
    }
    // A personal client acts as its person.
    const actor: Actor =
      principal.client.kind === "shared"
        ? { kind: "client", id: principal.client.id }
        : { kind: "user", id: principal.person?.id ?? "" };
    if (actor.kind === "user" && !actor.id) {
      throw new ActionCallError("forbidden");
    }
    return actor;
  }

  return {
    // The actor for this call, or an ActionCallError.
    admit(caller: Caller, rule: Rule): Actor {
      const actor = isAgentCaller(caller) ? caller.actor : actorOf(caller);
      permit(actor, rule);
      return actor;
    },

    // The same for an open live connection, by what it authenticated as:
    // one closes as its person is removed or its client revoked
    // (auth/live.ts), so what is sent to those still open asks People
    // nothing.
    admitConnected(principal: Principal, rule: Rule): Actor {
      const actor = actorOf(principal);
      weigh(actor, rule);
      return actor;
    },

    // For an actor already admitted, such as the one behind an action that
    // commands a device.
    permit,
    requireActiveAgent,
  };
}

export type Gate = ReturnType<typeof createGate>;
