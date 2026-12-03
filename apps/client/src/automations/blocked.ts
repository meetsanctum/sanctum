import {
  permissionWords,
  type AppInfo,
  type Language,
  type PieceInfo,
  type WorkflowInfo,
} from "@meetsanctum/app-sdk";
import { list } from "@meetsanctum/app-sdk/words";

import { looksRunning, pausedFor } from "../app-state";
import { problemText } from "./problems";
import { automationsWords } from "./words";

// An app that keeps an automation from running: the app that keeps it, or
// one whose pieces it uses, while that app isn't running, the app that keeps
// it while the app's grants don't cover it, which the core suspends it for,
// or an app one of whose pieces it uses needs a permission that is off. It
// says Can't run, as an automation that needs changing does, and its page
// says where to fix it: the app's settings, or Status for an app that
// stopped.

export type Blocked =
  | { app: AppInfo; kind: "paused" | "stopped" | "failed" | "down" | "off" }
  | {
      app: AppInfo;
      kind: "needs";
      /** The permissions its pieces need that are off, in the language. */
      lacks: string[];
    }
  | {
      app: AppInfo;
      kind: "suspended";
      /** The permissions it lacks, in the language. */
      lacks: string[];
      /** Why, for what no permission would cover. */
      message: string;
    };

/** What keeps it from running, or null while nothing app's does. */
export function blockedBy(
  language: Language,
  workflow: WorkflowInfo,
  apps: readonly AppInfo[],
  pieces: readonly PieceInfo[] = [],
): Blocked | null {
  const used = new Set(
    [workflow.app, ...workflow.graph.nodes.map((node) => node.app)].filter(
      (id): id is string => id !== null,
    ),
  );
  // The app that keeps it first, then the others in the order it uses them.
  const notRunning = [...used]
    .map((id) => apps.find((app) => app.id === id))
    .find((app) => app !== undefined && !looksRunning(app));
  if (notRunning) {
    return {
      app: notRunning,
      kind:
        notRunning.state === "stopped" ||
        notRunning.state === "failed" ||
        notRunning.state === "paused" ||
        notRunning.state === "off"
          ? notRunning.state
          : "down",
    };
  }
  for (const node of workflow.graph.nodes) {
    const piece = pieces.find(
      (each) =>
        each.kind === node.kind &&
        each.app === (node.app ?? null) &&
        each.id === node.piece,
    );
    const app = apps.find((each) => each.id === node.app);
    const off = (app ? (piece?.needs ?? []) : []).filter(
      (id) => !app!.permissions.includes(id),
    );
    if (app && off.length > 0) {
      return {
        app,
        kind: "needs",
        lacks: off.map((id) => permissionWords(language, id).title),
      };
    }
  }
  const keeper = apps.find((app) => app.id === workflow.app);
  const [first] = workflow.suspended;
  if (!keeper || !first) return null;
  return {
    app: keeper,
    kind: "suspended",
    lacks: [
      ...new Set(
        workflow.suspended.flatMap((each) =>
          each.code === "not_held"
            ? [permissionWords(language, each.permission).title]
            : [],
        ),
      ),
    ],
    message: problemText(language, first, {
      app: (id) => apps.find((app) => app.id === id)?.name,
      device: () => undefined,
    }),
  };
}

// "“See your remotes' presses” and “Know when there's motion”".
function quoted(language: Language, titles: readonly string[]) {
  return list(language, titles.map(automationsWords[language].quoted));
}

/** The list's line: "Can't run while Moods is paused". */
export function blockedLine(language: Language, blocked: Blocked) {
  const words = automationsWords[language].blocked;
  const { name } = blocked.app;
  switch (blocked.kind) {
    case "paused":
      return words.paused(name);
    case "off":
      return words.off(name);
    case "stopped":
    case "failed":
    case "down":
      return words.notRunning(name);
    case "needs":
      return words.without(quoted(language, blocked.lacks));
    case "suspended":
      return blocked.lacks.length > 0
        ? words.without(quoted(language, blocked.lacks))
        : words.untilChanged(name);
  }
}

/** What its page says: why it can't run and what to do. */
export function blockedWords(language: Language, blocked: Blocked) {
  const { blockedTitle: title, blockedDetail: detail } =
    automationsWords[language];
  const { name } = blocked.app;
  switch (blocked.kind) {
    case "paused": {
      const needs = pausedFor(blocked.app);
      return {
        title: title.paused(name),
        detail: needs
          ? detail.paused(name, permissionWords(language, needs.id).title)
          : detail.pausedOff(name),
      };
    }
    case "stopped":
      return { title: title.notRunning(name), detail: detail.stopped(name) };
    case "off":
      return { title: title.off(name), detail: detail.off(name) };
    case "failed":
      return { title: title.notRunning(name), detail: detail.failed(name) };
    case "down":
      return { title: title.notRunning(name), detail: detail.down(name) };
    case "needs":
      return {
        title: title.without(quoted(language, blocked.lacks)),
        detail:
          blocked.lacks.length === 1
            ? detail.needsOne(name)
            : detail.needsMore(name),
      };
    case "suspended":
      return blocked.lacks.length > 0
        ? {
            title: title.without(quoted(language, blocked.lacks)),
            detail:
              blocked.lacks.length === 1
                ? detail.lacksOne(name)
                : detail.lacksMore(name),
          }
        : {
            title: title.cantRun,
            detail: detail.suspended(blocked.message, name),
          };
  }
}
