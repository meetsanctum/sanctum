import {
  isLocalized,
  type ActivityCaused,
  type ActivityInfo,
  type ActivityRun,
  type ActivityThing,
  type ActivityThingType,
  type ActivityTrigger,
  type ActivityWho,
  type AiOfferInfo,
  type Localized,
} from "@meetsanctum/app-sdk";

import { assistantOf } from "../agents/assistants.js";
import type { Activity, ActivityEntry } from "./activity.js";

// How clients see an entry of the activity log: who did it, found at the
// start of its causes, so a light a press turned on through a workflow and
// Moods names the press; the app and the workflow run behind it; what it is
// about, by its name now, or then once it is gone; and for a press or a run,
// what it led to. An app's words, its name, its action's and what it offers
// AI agents, and a driver's problems, are looked up by the ids an entry
// keeps, in the reader's language. Entries from before kept their words in
// English, which they show as they are.

/** Where names come from: the core's modules, by id; null for what they no longer have. */
export type ActivityLookups = {
  person(id: string): {
    name: string;
    colour: string;
    avatar: string | null;
  } | null;
  // Revoked clients too.
  client(id: string): string | null;
  app(id: string): string | null;
  // An app's action's title, and what one about a device says it did.
  action(
    app: string,
    id: string,
  ): { title: string; done: string | null } | null;
  // What an app offers AI agents, by its title.
  offer(app: string, id: string, kind?: AiOfferInfo["kind"]): string | null;
  offeredName(name: Localized): string;
  // A driver's problem, in its words.
  problem(app: string, id: string): string | null;
  workflow(id: string): { name: string; app: string | null } | null;
  device(id: string): string | null;
  room(id: string): string | null;
  floor(id: string): string | null;
  dashboard(id: string): string | null;
};

// What an action is about, by the start of its name.
const subjectTypes: [string, ActivityThingType][] = [
  ["device.", "device"],
  ["history.", "device"],
  ["workflow.", "workflow"],
  ["room.", "room"],
  ["floor.", "floor"],
  ["person.", "person"],
  ["login.", "person"],
  ["password.", "person"],
  ["invite.", "person"],
  ["client.", "client"],
  // The agent a setup added.
  ["agents.add", "client"],
  ["dashboard.", "dashboard"],
];

// A cause's causes are followed this far at most.
const deepest = 6;

const isApp = (source: string) => source.includes(".");
const isPress = (entry: ActivityEntry) =>
  entry.source === "devices" && entry.action === "device.press";
const isRun = (entry: ActivityEntry) =>
  entry.source === "workflows" && entry.action === "workflow.run";

function actorOf(actor: string | null) {
  if (!actor) return null;
  const at = actor.indexOf(":");
  return at < 0
    ? { kind: actor, id: "" }
    : { kind: actor.slice(0, at), id: actor.slice(at + 1) };
}

export function createActivityViews(
  activity: Pick<Activity, "get" | "causedBy" | "nameThen">,
  lookups: ActivityLookups,
) {
  function nameOf(type: ActivityThingType, id: string): string | null {
    switch (type) {
      case "device":
        return lookups.device(id);
      case "workflow":
        return lookups.workflow(id)?.name ?? null;
      case "room":
        return lookups.room(id);
      case "floor":
        return lookups.floor(id);
      case "person":
        return lookups.person(id)?.name ?? null;
      case "client":
        return lookups.client(id);
      case "dashboard":
        return lookups.dashboard(id);
    }
  }

  function thing(type: ActivityThingType, id: string): ActivityThing {
    const name = nameOf(type, id);
    return name === null
      ? { type, id, name: activity.nameThen(id), gone: true }
      : { type, id, name, gone: false };
  }

  function subjectOf(
    entry: ActivityEntry,
    isDeviceAction: boolean,
  ): ActivityThing | null {
    if (!entry.subjectId) return null;
    const type = isDeviceAction
      ? "device"
      : subjectTypes.find(([prefix]) => entry.action.startsWith(prefix))?.[1];
    return type ? thing(type, entry.subjectId) : null;
  }

  // The entry, then what caused it, back to the start.
  function chainOf(entry: ActivityEntry) {
    const chain = [entry];
    let at = entry;
    while (at.causeId && chain.length < deepest) {
      const cause = activity.get(at.causeId);
      if (!cause) break;
      chain.push(cause);
      at = cause;
    }
    return chain;
  }

  function whoOf(origin: ActivityEntry): ActivityWho {
    if (isPress(origin) && origin.subjectId) {
      return {
        kind: "press",
        device: origin.subjectId,
        name: thing("device", origin.subjectId).name,
        action: String(origin.detail?.action ?? ""),
      };
    }
    if (origin.personId) {
      const person = lookups.person(origin.personId);
      return {
        kind: "person",
        id: origin.personId,
        name: person?.name ?? activity.nameThen(origin.personId),
        colour: person?.colour ?? null,
        avatar: person?.avatar ?? null,
      };
    }
    if (origin.clientId) {
      return {
        kind: "client",
        id: origin.clientId,
        name: origin.clientName ?? lookups.client(origin.clientId),
      };
    }
    const actor = actorOf(origin.actor);
    switch (actor?.kind) {
      case "workflow":
        return {
          kind: "workflow",
          id: actor.id,
          name: thing("workflow", actor.id).name,
        };
      case "app":
        return { kind: "app", id: actor.id, name: lookups.app(actor.id) };
      case "assistant-run": {
        // Who added it, or for an assistant app who asked, by their name
        // now, or as it was while they're gone.
        const by = origin.agentAddedBy;
        const named = by && {
          ...by,
          name:
            (by.kind === "person"
              ? lookups.person(by.id)?.name
              : by.kind === "speaker"
                ? lookups.device(by.id)
                : lookups.client(by.id)) ?? by.name,
        };
        const assistant = assistantOf(actor.id);
        return assistant
          ? {
              kind: "agent",
              id: actor.id,
              name: lookups.app(assistant.appId) ?? origin.clientName,
              addedBy: null,
              ...(named ? { askedBy: named } : {}),
            }
          : {
              kind: "agent",
              id: actor.id,
              name: origin.clientName,
              addedBy: named,
            };
      }
      // A smart speaker someone asked, by its name now or as it was then.
      case "speaker":
        return {
          kind: "speaker",
          id: actor.id,
          name: lookups.device(actor.id) ?? origin.clientName,
        };
      case "device":
        return { kind: "device" };
      case "sanctum":
        return { kind: "sanctum" };
    }
    return origin.source === "manager"
      ? { kind: "sanctum" }
      : { kind: "nobody" };
  }

  function runOf(chain: ActivityEntry[]): ActivityRun | null {
    const run = chain.find(isRun);
    if (!run?.subjectId) return null;
    const workflow = lookups.workflow(run.subjectId);
    return {
      entry: run.id,
      workflow: run.subjectId,
      name: workflow?.name ?? activity.nameThen(run.subjectId),
      app: run.app ?? workflow?.app ?? null,
      trigger: (run.detail?.trigger as ActivityTrigger | undefined) ?? {
        piece: "manual",
        app: null,
      },
    };
  }

  function appOf(chain: ActivityEntry[]) {
    const id =
      chain.find((each) => each.app)?.app ??
      chain.find((each) => isApp(each.source))?.source;
    return id ? { id, name: lookups.app(id) } : null;
  }

  // What a press or a run led to, through the runs and apps' actions it
  // caused.
  function causedOf(entry: ActivityEntry): ActivityCaused | null {
    if (!isPress(entry) && !isRun(entry)) {
      return null;
    }
    const runs = new Map<string, ActivityThing>();
    const apps = new Map<string, string | null>();
    const devices = new Map<string, ActivityThing>();
    let failed = 0;
    let level = [entry.id];
    for (let depth = 0; depth < 3 && level.length > 0; depth++) {
      const next: string[] = [];
      for (const caused of activity.causedBy(level)) {
        next.push(caused.id);
        if (isRun(caused) && caused.subjectId) {
          const workflow = lookups.workflow(caused.subjectId);
          const keeper = caused.app ?? workflow?.app;
          if (keeper) apps.set(keeper, lookups.app(keeper));
          else runs.set(caused.subjectId, thing("workflow", caused.subjectId));
        } else if (isApp(caused.source)) {
          apps.set(caused.source, lookups.app(caused.source));
        } else if (caused.action === "device.command" && caused.subjectId) {
          if (caused.app) apps.set(caused.app, lookups.app(caused.app));
          devices.set(caused.subjectId, thing("device", caused.subjectId));
          if (caused.outcome !== "ok") failed++;
        }
      }
      level = next;
    }
    return {
      runs: [...runs.values()],
      apps: [...apps].map(([id, name]) => ({ id, name })),
      devices: [...devices.values()],
      failed,
    };
  }

  // What an action about a device said, as entries from before kept it.
  function keptAction(entry: ActivityEntry) {
    const { actionTitle, actionDone } = entry.detail ?? {};
    return typeof actionTitle === "string" && typeof actionDone === "string"
      ? { title: actionTitle, done: actionDone }
      : null;
  }

  // An entry's detail with an app's words in place of their ids.
  function worded(
    entry: ActivityEntry,
    detail: NonNullable<ActivityEntry["detail"]>,
  ): ActivityEntry["detail"] {
    const app = typeof detail.app === "string" ? detail.app : entry.app;
    if (!app) return detail;
    switch (entry.action) {
      case "models.turn":
        return typeof detail.appName === "string"
          ? detail
          : { ...detail, appName: lookups.app(app) };
      case "agents.can-use": {
        if (typeof detail.title === "string") return detail;
        const { offerKind, ...shown } = detail;
        const kind =
          offerKind === "action" || offerKind === "entity"
            ? offerKind
            : undefined;
        const item = String(detail.item ?? "");
        return { ...shown, title: lookups.offer(app, item, kind) ?? item };
      }
      case "device.problem": {
        const { problemId, ...shown } = detail;
        return typeof problemId === "string"
          ? { ...shown, problem: lookups.problem(app, problemId) }
          : detail;
      }
    }
    return detail;
  }

  return {
    info(entry: ActivityEntry): ActivityInfo {
      const chain = chainOf(entry);
      let detail = entry.detail;
      let app = appOf(chain);
      if (
        app &&
        entry.action === "app.add" &&
        detail &&
        "offeredName" in detail
      ) {
        const { offeredName, ...shown } = detail;
        if (
          isLocalized(offeredName) &&
          (entry.outcome === "refused" || !app.name)
        ) {
          app = { ...app, name: lookups.offeredName(offeredName) };
        }
        detail = shown;
      }
      const fromApp = isApp(entry.source);
      const legacy = fromApp ? keptAction(entry) : null;
      const action = fromApp
        ? (legacy ?? lookups.action(entry.source, entry.action))
        : null;
      // The action runner verifies the device and records it with the call.
      const isDeviceAction =
        fromApp &&
        entry.subjectId !== null &&
        (legacy !== null || detail?.deviceAction === true);
      if (isDeviceAction) detail = null;
      else if (detail) detail = worded(entry, detail);
      // Keep the recorded kind for filtering when a device changes kinds.
      if (entry.kind === "devices" && detail && "capabilityKind" in detail) {
        const { capabilityKind: _capabilityKind, ...shown } = detail;
        detail = shown;
      }
      return {
        id: entry.id,
        at: entry.at.toISOString(),
        firstAt: entry.firstAt?.toISOString() ?? null,
        count: entry.count,
        kind: entry.kind ?? "setup",
        source: entry.source,
        action: entry.action,
        title: action?.title ?? null,
        done: isDeviceAction ? (action?.done ?? null) : null,
        outcome: entry.outcome,
        reason: entry.reason,
        detail,
        who: whoOf(chain.at(-1)!),
        app,
        run: runOf(chain),
        subject: subjectOf(entry, isDeviceAction),
        causeId: entry.causeId,
        caused: causedOf(entry),
      };
    },

    /** The entries behind this one, to tell clients again once it is written. */
    causesOf(entry: ActivityEntry): ActivityEntry[] {
      return chainOf(entry).slice(1);
    },
  };
}

export type ActivityViews = ReturnType<typeof createActivityViews>;
