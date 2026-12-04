import { plural } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";

// What the shell says of an app's state in English, the same wherever it
// shows: its word and why on Apps' list and its settings, the notice above
// its pages, turning it off, a newer version that waits for someone, and
// apps updating together. A name in them is an app's.

// An app's name as its own: "Moods'", "Weather's".
const possessive = (name: string) =>
  /s$/.test(name) ? `${name}'` : `${name}'s`;

export const failureWindow = "10 minutes";
const failuresInWindow = `5 failures in ${failureWindow}`;

export const en = {
  /** Its state in a word, beside its mark, on its tiles and on its devices'. */
  briefs: {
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
  },
  // Why, after the word on Apps' list and its settings.
  restartQueued: "Restart queued",
  updateQueued: (version: string) => `Update to ${version} queued`,
  afterUpdate: "After the update",
  /** The version an update or going back is on its way to. */
  toVersion: (version: string) => `To ${version}`,
  /** Under its name on Apps' list while nothing needs saying. */
  version: (version: string) => `Version ${version}`,
  notStoppedCleanly: `It didn't stop cleanly, so it starts again when ${productName} restarts`,
  /** With what stopped it the last time, in its inline form. */
  givenUp: (failure: string) =>
    `Stopped after ${failuresInWindow}. The last time, ${failure}.`,
  /** Why it stopped trying, after its name: "Zigbee stopped after …". */
  givenUpInline: `stopped after ${failuresInWindow}`,
  /** A permission it needs that is off, by its title. */
  needs: (permission: string) => `Needs “${permission}”`,
  needsOff: "Needs a permission that's off",
  /** How often it has restarted lately, from the second time. */
  restartedTimes: {
    second: `Second time in ${failureWindow}`,
    third: `Third time in ${failureWindow}`,
    fourth: `Fourth time in ${failureWindow}`,
  },
  waitingForProduct: `Waiting for ${productName}`,
  /** What the core says it waits for, by its code. */
  waits: {
    updateTurn: "Waiting for its turn to update",
    goBackTurn: "Waiting for its turn to go back",
    dataBack: "Waiting for its data to come back",
    reachDevices: "Waiting for an update that lets it reach your devices",
  },
  /** It went back because someone chose to. */
  wentBack: (version: string, from: string) =>
    `Went back to ${version} from ${from}`,
  /** It went back by itself: "Version 0.4.0 didn't start, so it's back on 0.3.0". */
  wasntReady: (from: string, version: string) =>
    `Version ${from} wasn't ready, so it's back on ${version}`,
  didntStart: (from: string, version: string) =>
    `Version ${from} didn't start, so it's back on ${version}`,
  /** What stopped it, as a sentence of its own. */
  failures: {
    crashed: "It stopped after an error in its code",
    out_of_memory: "It ran out of memory",
    hung: "It stopped answering",
    failed_start: "It didn't start",
  },
  /** What stopped it, after a colon or "The last time,": "it ran out of memory". */
  failuresInline: {
    crashed: "it stopped after an error in its code",
    out_of_memory: "it ran out of memory",
    hung: "it stopped answering",
    failed_start: "it didn't start",
  },
  // The notice above its pages and on its settings: a title and a line.
  notice: {
    updateWaits: (app: string, version: string) =>
      `${app} is waiting to update to ${version}`,
    restartWaits: (app: string) => `${app} is waiting to restart`,
    restartsAfterUpdate: (app: string) =>
      `${app} is restarting after the update`,
    updatingTo: (app: string, version: string) =>
      `${app} is updating to ${version}`,
    devicesBack: (app: string) => `Your ${app} devices are back once it has.`,
    startsOnceDone: "It starts by itself once it has.",
    goingBackTo: (app: string, version: string) =>
      `${app} is going back to ${version}`,
    startsOnceDataIsBack: "It starts by itself once its data is back.",
    staysOn: (version: string) =>
      `It stays on ${version} until a newer version arrives.`,
    triesAgain: "It tries again later.",
    notTriedAgain: "It isn't tried again until a newer version arrives.",
    off: (app: string) => `${app} is off`,
    notRunning: (app: string) => `${app} isn't running`,
    notStoppedCleanly: `It didn't stop cleanly, so it starts again only when ${productName} restarts.`,
    /** With what stopped it the last time, in its inline form. */
    givenUp: (failure: string) =>
      `It stopped after ${failuresInWindow}. The last time, ${failure}.`,
    paused: (app: string) => `${app} is paused`,
    /** What it needs, by the permission's title, and where to turn it on. */
    needsBelow: (permission: string) =>
      `It needs “${permission}” to work. Turn it back on below to start it again.`,
    needsInSettings: (permission: string) =>
      `It needs “${permission}” to work. Turn it back on in its settings to start it again.`,
    needsOffBelow:
      "It needs a permission that's off to work. Turn it back on below to start it again.",
    needsOffInSettings:
      "It needs a permission that's off to work. Turn it back on in its settings to start it again.",
    waitingForProduct: (app: string) => `${app} is waiting for ${productName}`,
    /**
     * What it waits for, as it says it, made a sentence where it reads as
     * one: "Weather is waiting for the internet" from "Waiting for the
     * internet"; otherwise, the app's waiting state followed by its reason.
     */
    waiting: (app: string, waiting: string) => {
      const what = /^waiting (.+)$/is.exec(`${waiting}`)?.[1];
      return what === undefined
        ? `${app} is waiting: ${waiting}`
        : `${app} is waiting ${what}`;
    },
    startsOnceItCan: "It starts by itself once it can.",
    adding: (app: string) => `Adding ${app}`,
    opensHere: "It opens here once it's running.",
    restarting: (app: string) => `${app} is restarting`,
    starting: (app: string) => `${app} is starting`,
    /** What stopped it, as a sentence of its own. */
    restartsAfter: (failure: string) =>
      `${failure}, and it starts again by itself.`,
    startsAgain: "It starts again by itself.",
    openSystem: "Open System",
    openSettings: "Open settings",
  },
  turnOn: "Turn on",
  turnOnApp: (app: string) => `Turn on ${app}`,
  turnOnAgain: (app: string) => `Try again to turn on ${app}`,
  restart: "Restart",
  restartApp: (app: string) => `Restart ${app}`,
  restartAgain: (app: string) => `Try again to restart ${app}`,
  // What turning it off takes away, joined with `and`, the first leading.
  /** A room section by its title and kind: "Moods", "Natural Light tiles". */
  section: (title: string, kind: "tiles" | "buttons") =>
    /s$/.test(title)
      ? title
      : `${title} ${kind === "tiles" ? "tiles" : "buttons"}`,
  /** Turning it off: what goes. */
  goes: {
    cards: (count: number) =>
      plural("en", count, {
        one: "Its card leaves Home",
        other: "Its # cards leave Home",
      }),
    section: (section: string) => `Its ${section} leave every room`,
    devices: (count: number) =>
      plural("en", count, {
        one: "Its device goes offline, and remotes and automations can't use it",
        other:
          "Its # devices go offline, and remotes and automations can't use them",
      }),
    nothing: "It stops running",
  },
  /** What goes, after the first. */
  goesAfter: {
    cards: (count: number) =>
      plural("en", count, {
        one: "its card leaves Home",
        other: "its # cards leave Home",
      }),
    section: (section: string) => `its ${section} leave every room`,
    devices: (count: number) =>
      plural("en", count, {
        one: "its device goes offline, and remotes and automations can't use it",
        other:
          "its # devices go offline, and remotes and automations can't use them",
      }),
  },
  /** Once it's off: what is gone. */
  gone: {
    cards: (count: number) =>
      plural("en", count, {
        one: "Its card isn't on Home",
        other: "Its # cards aren't on Home",
      }),
    section: (section: string) => `Its ${section} aren't in any room`,
    devices: (count: number) =>
      plural("en", count, {
        one: "Its device is offline",
        other: "Its # devices are offline",
      }),
    nothing: "It doesn't run",
  },
  /** What is gone, after the first. */
  goneAfter: {
    cards: (count: number) =>
      plural("en", count, {
        one: "its card isn't on Home",
        other: "its # cards aren't on Home",
      }),
    section: (section: string) => `its ${section} aren't in any room`,
    devices: (count: number) =>
      plural("en", count, {
        one: "its device is offline",
        other: "its # devices are offline",
      }),
  },
  /** One more of what goes or is gone. */
  and: (parts: string, part: string) => `${parts}, and ${part}`,
  /** What turning it off asks about, with what goes. */
  turningOff: (goes: string) =>
    `${goes} until you turn it back on. Its data stays.`,
  /** Its notice once it's off, with what is gone. */
  isOff: (gone: string) =>
    `${gone}. Its data stays, so turning it on brings everything back.`,
  /** The same, for an app in a container of its own, which gives its memory back. */
  isOffWithoutMemory: (gone: string) =>
    `${gone}, and it uses no memory. Its data stays, so turning it on brings everything back.`,
  // A newer version that waits for someone to allow what it newly needs, or
  // for memory.
  /** A permission's title inside "It needs to …": "control your lights". */
  needed: (permission: string) =>
    `${permission}`.replace(/^./, (first) => first.toLowerCase()),
  versionWaits: (app: string, version: string) =>
    `${app} ${version} is waiting`,
  needsMemory: (megabytes: number) =>
    `It needs ${megabytes} MB more memory. Turning off an app you don't use makes room.`,
  cantRun: (app: string) => `${app} can't run on this ${productName}`,
  /** For one someone turned off, with what it needs: "see your lights". */
  allowSoItRuns: (version: string, needs: string) =>
    `Allow ${version} so it can run. It needs to ${needs}.`,
  allowToStart: (version: string, needs: string) =>
    `Allow ${version} to start it again. It needs to ${needs}.`,
  staysUntilAllowed: (needs: string, app: string, version: string) =>
    `It needs to ${needs}. ${app} stays on ${version} until someone allows it.`,
  // Needs attention's line for one that waits.
  waitsForMemory: (version: string, megabytes: number) =>
    `${version} is waiting: it needs ${megabytes} MB more memory`,
  cantRunAllow: (version: string) =>
    `Can't run on this ${productName}: allow ${version} to start it again`,
  waitsFor: (version: string, needs: string) =>
    `${version} is waiting: it needs to ${needs}`,
  // Review, and the sheet it opens.
  review: "Review",
  startVersion: (app: string, version: string) => `Start ${app} ${version}?`,
  updateTo: (app: string, version: string) => `Update ${app} to ${version}?`,
  /** Over the permissions, counted. */
  needsToWork: (count: number) =>
    plural("en", count, {
      one: "It needs this to work:",
      other: "It needs these to work:",
    }),
  alsoNeedsToWork: (count: number) =>
    plural("en", count, {
      one: "The new version also needs this to work:",
      other: "The new version also needs these to work:",
    }),
  /** Under the permissions of a version that waits to start, counted. */
  pausesLater: (count: number, app: string) =>
    `Turning ${count === 1 ? "this" : "these"} off later pauses ${app}.`,
  /** Under the permissions of an update, counted. */
  staysAndPausesLater: (count: number, app: string) =>
    `Everything it may do now stays as it is. Turning ${count === 1 ? "this" : "these"} off later pauses ${app}.`,
  changedMeanwhile:
    "It changed meanwhile, as when it was allowed on another device. Close this and look again.",
  notAllowed: (app: string) => `${possessive(app)} update wasn't allowed`,
  notNow: "Not now",
  allow: "Allow",
  // Apps updating together, as after the system's own update: Home's Apps
  // tile and System's Updates.
  /** "Updating 2 of 7": the app under way, counting from 1. */
  updatingCount: (at: number, total: number) => `Updating ${at} of ${total}`,
  finishingTitle: "Finishing the update",
  finishingLine:
    "Apps restart one at a time, those that run your devices first.",
  /** What the progress bar and Home's tile are of. */
  apps: "Apps",
  homeStatus: "Home status",
  /** Home's tile, for a screen reader. */
  appsUpdating: (at: number, total: number) =>
    `Apps, updating ${at} of ${total}`,
};
