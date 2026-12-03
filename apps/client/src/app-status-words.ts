import type { AppInfo, Language } from "@meetsanctum/app-sdk";

import { givenUpWords } from "./app-state-words.en";
import {
  isRebuild,
  isWaitingForUpdateTurn,
  looksRunning,
  lowerFirst,
  needsWords,
  stateShort,
  waitingWords,
  whyItStopped,
  wentBackWords,
} from "./app-state";
import { productName } from "./brand";

// An app's state as Settings says it, the same on Apps' list and on the app's
// own page: a short word beside a dot or a spinner, and, unless it simply
// runs, why. A category whose devices it brings says the word too, with
// waiting folded into what it waits to do, since only the app's own pages
// need say which step it's on. A build of the version it runs restarts
// rather than updates, as nothing someone would call new has arrived.

/** What its mark says: running, quietly not, wrong, or under way. */
export type AppTone = "running" | "quiet" | "wrong" | "underWay";

export type AppStatus = {
  tone: AppTone;
  /** "Running", "Restarting", "Waiting", "Not running". */
  word: string;
  /** What a category of its devices says: "Restarting", "Updating". */
  brief: AppBrief;
  /** Why, where there's more than the word: "Waiting for Zigbee2MQTT". */
  reason?: string;
};

const ordinals = ["", "", "second", "third", "fourth"];

const sentence = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** Whether it's on its way to a new build or version, waiting for it or starting it. */
export function isInUpdate(app: AppInfo) {
  return (
    app.run?.update?.stage === "updating" &&
    (app.state === "starting" ||
      app.state === "waiting" ||
      app.state === "restarting")
  );
}

export function appStatus(app: AppInfo): AppStatus {
  const update = app.run?.update;
  const isUnderWay =
    app.state === "starting" ||
    app.state === "waiting" ||
    app.state === "restarting";
  if (update?.stage === "updating" && isInUpdate(app)) {
    const restarts = isRebuild(update);
    const brief = restarts ? "restarting" : "updating";
    if (app.state === "waiting") {
      return {
        tone: "quiet",
        word: "Waiting",
        brief,
        reason: isWaitingForUpdateTurn(app)
          ? restarts
            ? "Restart queued"
            : `Update to ${update.to} queued`
          : waitingWords(app),
      };
    }
    return {
      tone: "underWay",
      word: appBriefWord(brief),
      brief,
      reason: restarts ? "After the update" : `To ${update.to}`,
    };
  }
  // Someone just asked, and it hasn't stopped yet.
  if (
    update?.stage === "goingBack" &&
    (isUnderWay || app.state === "running")
  ) {
    return {
      tone: "underWay",
      word: "Going back",
      brief: "goingBack",
      reason: `To ${update.to}`,
    };
  }
  switch (app.state) {
    case "running":
      return {
        tone: "running",
        word: "Running",
        brief: "running",
        ...(update?.stage === "wentBack"
          ? { reason: wentBackWords(app, update) }
          : {}),
      };
    case "off":
      return { tone: "quiet", word: "Off", brief: "off" };
    case "paused":
      return {
        tone: "quiet",
        word: "Paused",
        brief: "paused",
        reason: sentence(needsWords(app).replace(/^it /, "")),
      };
    case "stopped":
      return {
        tone: "wrong",
        word: "Not running",
        brief: "notRunning",
        reason: `It didn't stop cleanly, so it starts again when ${productName} restarts`,
      };
    case "failed":
      return {
        tone: "wrong",
        word: "Not running",
        brief: "notRunning",
        reason: `${givenUpWords.standalone}. The last time, ${lowerFirst(whyItStopped(app))}.`,
      };
    case "waiting":
      return {
        tone: "quiet",
        word: "Waiting",
        brief: "waiting",
        reason: waitingWords(app),
      };
    case "restarting": {
      const time = ordinals[app.run?.failures ?? 0];
      return {
        tone: "underWay",
        word: "Restarting",
        brief: "restarting",
        ...(time ? { reason: sentence(`${time} time in 10 minutes`) } : {}),
      };
    }
    case "starting": {
      const brief = app.run?.isAdding ? "adding" : "starting";
      return { tone: "underWay", word: appBriefWord(brief), brief };
    }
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
export function appTileWord(app: AppInfo) {
  if (isQuietlyDown(app)) return null;
  const status = appStatus(app);
  return status.tone === "underWay" || isInUpdate(app)
    ? appBriefWord(status.brief)
    : stateShort(app);
}

/**
 * What each app that isn't running is doing, by its id, which the devices
 * it brings say while they don't answer.
 */
export function appWordsOf(apps: readonly AppInfo[]) {
  const words = new Map<string, AppBrief>();
  for (const app of apps) {
    // One someone turned off leaves its devices offline, as they asked.
    if (app.state === "off" || isQuietlyDown(app)) continue;
    const status = appStatus(app);
    if (status.tone !== "running") words.set(app.id, status.brief);
  }
  return words;
}

const en = {
  updating: "Updating",
  goingBack: "Going back",
  restarting: "Restarting",
  starting: "Starting",
  adding: "Adding",
  waiting: "Waiting",
  paused: "Paused",
  notRunning: "Not running",
  running: "Running",
  off: "Off",
} as const;

export type AppBrief = keyof typeof en;

const de: Record<AppBrief, string> = {
  updating: "Wird aktualisiert",
  goingBack: "Kehrt zur vorherigen Version zurück",
  restarting: "Wird neu gestartet",
  starting: "Startet",
  adding: "Wird hinzugefügt",
  waiting: "Wartet",
  paused: "Pausiert",
  notRunning: "Läuft nicht",
  running: "Läuft",
  off: "Aus",
};

const appBriefWords = { en, de };
export const appBriefWord = (brief: AppBrief, language: Language = "en") =>
  appBriefWords[language][brief];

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
  statuses: readonly (AppBrief | undefined)[],
  language: Language = "en",
) {
  const distinct = new Set(statuses);
  if (
    ![...distinct].every((status) => status && appBriefOrder.includes(status))
  )
    return;
  const first = appBriefOrder.find((status) => distinct.has(status));
  return first && appBriefWord(first, language);
}

/** The word under an app's name on Apps' list: why, else its version. */
export const appDetail = (app: AppInfo, status = appStatus(app)) =>
  status.reason ?? `Version ${app.version}`;
