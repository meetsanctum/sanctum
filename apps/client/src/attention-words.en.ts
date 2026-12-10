import { plural } from "@meetsanctum/app-sdk/words";

import { en as appState } from "./app-state-words.en";
import { productName } from "./brand";

// What needs attention says in English, in Settings' Needs Attention and on
// the dashboard's Attention tile: what is wrong with an app that isn't
// running or a device that needs someone, and what to do. A name in them is
// an app's or a device's.

export const en = {
  // An app's line: what is wrong and what to do.
  apps: {
    notRunningRestart: `Not running: restart ${productName} to start it`,
    notRunningGivenUp: `Not running: ${appState.givenUpInline}`,
    /**
     * What it waits for, and since when on the home clock: "Waiting for
     * Zigbee since 18:40. It starts by itself once it can".
     */
    waitingSince: (waiting: string, time: string) =>
      `${waiting} since ${time}. It starts by itself once it can`,
    /** What it needs: "Paused: it needs “Network”". */
    paused: (permission: string | undefined) =>
      permission
        ? `Paused: it needs “${permission}”`
        : "Paused: it needs a permission that's off",
  },
  // An app, as a screen reader hears it.
  spokenApps: {
    notRunning: (app: string) => `${app} isn't running`,
    /** A newer version waiting: "Weather 0.4.0 is waiting". */
    versionWaiting: (app: string, version: string) =>
      `${app} ${version} is waiting`,
    wentBack: (app: string, version: string) =>
      `${app} went back to ${version}`,
    waiting: (app: string) => `${app} is waiting`,
    paused: (app: string) => `${app} is paused`,
  },
  /** A device's problem its driver has no words for. */
  somethingWrong: "Something is wrong with it",
  // A device's line, led by its most pressing reason: what is wrong and
  // what to do.
  lead: {
    left: "Not paired any more: add it again or remove it",
    offline: "Offline: check it's switched on and in range",
    off: "Off: turn it on",
    room: "No room yet: choose one",
  },
  /**
   * What must stay on, off since a time today or a day before: "Off since
   * 09:12", "Off since 3 Dec". Its row's Turn on button says what to do.
   */
  offSince: (time: string) => `Off since ${time}`,
  // A device's reasons after the one that leads.
  following: {
    left: "Not paired any more",
    offline: "Offline",
    off: "Off",
    room: "No room yet",
  },
  // A reason in a word or two, for the Attention tile.
  short: {
    left: "Not paired",
    repair: "Needs repair",
    notWorking: "Not working",
    offline: "Offline",
    off: "Off",
    room: "No room",
  },
  // A device, as a screen reader hears it.
  spokenDevices: {
    left: (device: string) => `${device} isn't paired any more`,
    /** "Hall Light: Its bulb is loose". */
    problem: (device: string, problem: string) => `${device}: ${problem}`,
    offline: (device: string) => `${device} is offline`,
    off: (device: string) => `${device} is off`,
    room: (device: string) => `${device} has no room`,
  },
  // The dashboard's Attention tile.
  tile: {
    title: "Attention",
    notRunning: "Not running",
    /** An app's newer version waiting: "0.4.0 waits". */
    versionWaits: (version: string) => `${version} waits`,
    /** An app that went back to the version before: "Back on 0.3.0". */
    backOn: (version: string) => `Back on ${version}`,
    /** Sanctum's problems, counted. */
    problems: (count: number) =>
      plural("en", count, { one: "# problem", other: "# problems" }),
    /** Sanctum's problems, for a screen reader: "Sanctum: Too hot, 83°C". */
    hostProblems: (problems: string) => `${productName}: ${problems}`,
    apps: (count: number) =>
      plural("en", count, { one: "# app", other: "# apps" }),
    devices: (count: number) =>
      plural("en", count, { one: "# device", other: "# devices" }),
    /**
     * Several things, counted, then each as a screen reader hears it:
     * "Attention, Sanctum, 2 devices: …".
     */
    label: (count: string, spoken: string) => `Attention, ${count}: ${spoken}`,
  },
};
