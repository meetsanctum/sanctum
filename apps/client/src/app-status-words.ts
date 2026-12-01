import type { AppInfo } from "@meetsanctum/app-sdk";

import {
  givenUpWords,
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
  brief: string;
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
    const restarts = isRebuild(update, app.version);
    const brief = restarts ? "Restarting" : "Updating";
    if (app.state === "waiting") {
      return {
        tone: "quiet",
        word: "Waiting",
        brief,
        reason: isWaitingForUpdateTurn(app)
          ? restarts
            ? "Restarts after the apps before it"
            : `Updates to ${update.to} after the apps before it`
          : waitingWords(app),
      };
    }
    return {
      tone: "underWay",
      word: brief,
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
      brief: "Going back",
      reason: `To ${update.to}`,
    };
  }
  switch (app.state) {
    case "running":
      return {
        tone: "running",
        word: "Running",
        brief: "Running",
        ...(update?.stage === "wentBack"
          ? { reason: wentBackWords(app, update) }
          : {}),
      };
    case "off":
      return { tone: "quiet", word: "Off", brief: "Off" };
    case "paused":
      return {
        tone: "quiet",
        word: "Paused",
        brief: "Paused",
        reason: sentence(needsWords(app).replace(/^it /, "")),
      };
    case "stopped":
      return {
        tone: "wrong",
        word: "Not running",
        brief: "Not running",
        reason: `It didn't stop cleanly, so it starts again when ${productName} restarts`,
      };
    case "failed":
      return {
        tone: "wrong",
        word: "Not running",
        brief: "Not running",
        reason: `${givenUpWords}. The last time, ${lowerFirst(whyItStopped(app))}.`,
      };
    case "waiting":
      return {
        tone: "quiet",
        word: "Waiting",
        brief: "Waiting",
        reason: waitingWords(app),
      };
    case "restarting": {
      const time = ordinals[app.run?.failures ?? 0];
      return {
        tone: "underWay",
        word: "Restarting",
        brief: "Restarting",
        ...(time ? { reason: sentence(`${time} time in 10 minutes`) } : {}),
      };
    }
    case "starting": {
      const word = app.run?.isAdding ? "Adding" : "Starting";
      return { tone: "underWay", word, brief: word };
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
    ? status.brief
    : stateShort(app);
}

/**
 * What each app that isn't running is doing, by its id, which the devices
 * it brings say while they don't answer.
 */
export function appWordsOf(apps: readonly AppInfo[]) {
  const words = new Map<string, string>();
  for (const app of apps) {
    // One someone turned off leaves its devices offline, as they asked.
    if (app.state === "off" || isQuietlyDown(app)) continue;
    const status = appStatus(app);
    if (status.tone !== "running") words.set(app.id, status.brief);
  }
  return words;
}

const appWordOrder = [
  "Updating",
  "Going back",
  "Restarting",
  "Starting",
  "Adding",
  "Waiting",
  "Paused",
  "Not running",
];

/** The leading app status when all the words describe apps that aren't running. */
export function leadingAppWord(words: readonly string[]) {
  const distinct = new Set(words);
  if (![...distinct].every((word) => appWordOrder.includes(word))) return;
  return appWordOrder.find((word) => distinct.has(word));
}

/** The word under an app's name on Apps' list: why, else its version. */
export const appDetail = (app: AppInfo, status = appStatus(app)) =>
  status.reason ?? `Version ${app.version}`;
