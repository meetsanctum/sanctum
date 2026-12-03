import type { AppInfo, Language } from "@meetsanctum/app-sdk";
import { cn } from "cn";
import { LoaderCircle } from "lucide-react";

import {
  isRebuild,
  isWaitingForUpdateTurn,
  looksRunning,
  needsWords,
  stateShort,
  waitingWords,
  whyItStopped,
  wentBackWords,
} from "./app-state";
import { appStateWords } from "./app-state-words";
import type { en } from "./app-state-words.en";

// An app's state as Settings says it, the same on Apps' list and on the app's
// own page: a short word beside a dot or a spinner, and, unless it simply
// runs, why. A category whose devices it brings says the word too, with
// waiting folded into what it waits to do, since only the app's own pages
// need say which step it's on. A build of the version it runs restarts
// rather than updates, as nothing someone would call new has arrived.

/** What its mark says: running, quietly not, wrong, or under way. */
export type AppTone = "running" | "quiet" | "wrong" | "underWay";

/** What a category of its devices says: "Restarting", "Updating". */
export type AppBrief = keyof typeof en.briefs;

export type AppStatus = {
  tone: AppTone;
  /** "Running", "Restarting", "Waiting", "Not running". */
  word: string;
  brief: AppBrief;
  /** Why, where there's more than the word: "Waiting for Zigbee2MQTT". */
  reason?: string;
};

const restartedTimes = [
  undefined,
  undefined,
  "second",
  "third",
  "fourth",
] as const;

/** Whether it's on its way to a new build or version, waiting for it or starting it. */
export function isInUpdate(app: AppInfo) {
  return (
    app.run?.update?.stage === "updating" &&
    (app.state === "starting" ||
      app.state === "waiting" ||
      app.state === "restarting")
  );
}

export function appStatus(language: Language, app: AppInfo): AppStatus {
  const words = appStateWords[language];
  const brief = (brief: AppBrief, tone: AppTone, reason?: string) => ({
    tone,
    word: words.briefs[brief],
    brief,
    ...(reason === undefined ? {} : { reason }),
  });
  const update = app.run?.update;
  const isUnderWay =
    app.state === "starting" ||
    app.state === "waiting" ||
    app.state === "restarting";
  if (update?.stage === "updating" && isInUpdate(app)) {
    const restarts = isRebuild(update);
    const kind = restarts ? "restarting" : "updating";
    if (app.state === "waiting") {
      return {
        tone: "quiet",
        word: words.briefs.waiting,
        brief: kind,
        reason: isWaitingForUpdateTurn(app)
          ? restarts
            ? words.restartQueued
            : words.updateQueued(update.to)
          : waitingWords(language, app),
      };
    }
    return brief(
      kind,
      "underWay",
      restarts ? words.afterUpdate : words.toVersion(update.to),
    );
  }
  // Someone just asked, and it hasn't stopped yet.
  if (
    update?.stage === "goingBack" &&
    (isUnderWay || app.state === "running")
  ) {
    return brief("goingBack", "underWay", words.toVersion(update.to));
  }
  switch (app.state) {
    case "running":
      return brief(
        "running",
        "running",
        update?.stage === "wentBack"
          ? wentBackWords(language, app, update)
          : undefined,
      );
    case "off":
      return brief("off", "quiet");
    case "paused":
      return brief("paused", "quiet", needsWords(language, app));
    case "stopped":
      return brief("notRunning", "wrong", words.notStoppedCleanly);
    case "failed":
      return brief(
        "notRunning",
        "wrong",
        words.givenUp(whyItStopped(language, app, "inline")),
      );
    case "waiting":
      return brief("waiting", "quiet", waitingWords(language, app));
    case "restarting": {
      const time = restartedTimes[app.run?.failures ?? 0];
      return brief(
        "restarting",
        "underWay",
        time && words.restartedTimes[time],
      );
    }
    case "starting":
      return brief(app.run?.isAdding ? "adding" : "starting", "underWay");
  }
}

// Down moments ago, or on its way up the first time, which Home doesn't
// show (app-state.tsx); an update shows at once, as Home's Apps tile does.
const isQuietlyDown = (app: AppInfo) => looksRunning(app) && !isInUpdate(app);

/**
 * What its tiles and cards say while it isn't running, as its devices do:
 * "Restarting" while it's on its way back, waiting in an update included,
 * else "Not running", "Paused" or "Off"; nothing while it runs.
 */
export function appTileWord(language: Language, app: AppInfo) {
  if (isQuietlyDown(app)) return null;
  const status = appStatus(language, app);
  return status.tone === "underWay" || isInUpdate(app)
    ? appBriefWord(language, status.brief)
    : stateShort(language, app);
}

/**
 * What each app that isn't running is doing, by its id, which the devices
 * it brings say while they don't answer.
 */
export function appWordsOf(language: Language, apps: readonly AppInfo[]) {
  const words = new Map<string, AppBrief>();
  for (const app of apps) {
    // One someone turned off leaves its devices offline, as they asked.
    if (app.state === "off" || isQuietlyDown(app)) continue;
    const status = appStatus(language, app);
    if (status.tone !== "running") words.set(app.id, status.brief);
  }
  return words;
}

export const appBriefWord = (language: Language, brief: AppBrief) =>
  appStateWords[language].briefs[brief];

const appBriefOrder: readonly AppBrief[] = [
  "updating",
  "goingBack",
  "restarting",
  "starting",
  "adding",
  "waiting",
  "paused",
  "notRunning",
];

/** The leading status when every tile or choice is waiting for its app. */
export function leadingAppWord(
  language: Language,
  statuses: readonly (AppBrief | undefined)[],
) {
  const distinct = new Set(statuses);
  if (
    ![...distinct].every((status) => status && appBriefOrder.includes(status))
  )
    return;
  const first = appBriefOrder.find((status) => distinct.has(status));
  return first && appBriefWord(language, first);
}

/** The word under an app's name on Apps' list: why, else its version. */
export const appDetail = (
  language: Language,
  app: AppInfo,
  status = appStatus(language, app),
) => status.reason ?? appStateWords[language].version(app.version);

const dots: Record<Exclude<AppTone, "underWay">, string> = {
  running: "bg-(--leaf)",
  quiet: "bg-muted-foreground",
  wrong: "bg-destructive",
};

/** Its state as a mark beside its word: a dot in the tone's colour, or a spinner while it's under way. */
export function AppStatusMark(props: { tone: AppTone; className?: string }) {
  return props.tone === "underWay" ? (
    <LoaderCircle
      aria-hidden="true"
      className={cn(
        "size-3 shrink-0 motion-safe:animate-spin",
        props.className,
      )}
    />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        "size-2 shrink-0 rounded-full",
        dots[props.tone],
        props.className,
      )}
    />
  );
}
