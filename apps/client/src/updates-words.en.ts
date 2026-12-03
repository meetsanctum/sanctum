import { plural } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";

// What System's Updates card says in English: the version Sanctum runs and
// its channel, the last update, the builds a dev host can update to, the
// confirmed Update and its steps, how it ended, and the notice after a
// restore from a backup.

export const en = {
  title: "Updates",
  /** A day and a time on the home clock: "25 Nov, 14:03". */
  dayAndTime: (day: string, time: string) => `${day}, ${time}`,
  // The channels, after the version.
  channels: {
    stable: "Stable channel",
    edge: "Edge channel",
    dev: "Dev channel",
  },
  version: "Version",
  notKnown: "Not known right now",
  waiting: `Waiting for ${productName} to answer…`,
  /** What Update does, off the dev channel. */
  updatesToNewest: {
    stable: "Updates to the newest stable release.",
    edge: "Updates to the newest edge release.",
    dev: "Updates to the newest dev release.",
  },
  update: "Update",
  /** Update, with the build chosen: "Update to 0.5.0-dev.12". */
  updateTo: (version: string) => `Update to ${version}`,
  // What went wrong, in words for the person who asked.
  problems: {
    busy: "Another update is already running.",
    invalidVersion: `${productName} can't update to this version.`,
    noAnswer: `${productName} didn't answer. Check that it's on, then try again.`,
    /** While the core or the manager restarts. */
    away: `${productName} didn't answer. It asks again every few seconds.`,
  },
  didntStart: "The update didn't start",
  versionsDidntLoad: "Versions didn't load",
  // The dialog that confirms Update.
  confirmTo: (version: string) => `Update to ${version}?`,
  confirmNewest: {
    stable: "Update to the newest stable release?",
    edge: "Update to the newest edge release?",
    dev: "Update to the newest dev release?",
  },
  /** What happens, with the version it goes back to if the new one fails. */
  confirmText: (current: string) =>
    `Your home backs up its data, then restarts with the new version. Its controls are unavailable for a minute or two. If the new version does not start, your home goes back to ${current} by itself.`,
  confirmTextWithoutVersion:
    "Your home backs up its data, then restarts with the new version. Its controls are unavailable for a minute or two. If the new version does not start, your home goes back to this one by itself.",
  cancel: "Cancel",
  // The update's steps.
  steps: {
    download: (version: string) => `Downloading ${version}`,
    backup: "Backing up your home's data",
    restart: "Starting the new version",
    check: "Checking that it works",
    finish: "Finishing",
  },
  /** Over the steps: "Updating to 0.5.0". */
  updatingTo: (version: string) => `Updating to ${version}`,
  /** The step after a failed check: "Going back to 0.4.2". */
  goingBackTo: (version: string) => `Going back to ${version}`,
  goingBackToPrevious: "Going back to the previous version",
  // How it ended.
  updatedTo: (version: string) => `Updated to ${version}`,
  upToDate: "Already up to date",
  rolledBack: "The update was rolled back",
  /** Why it was rolled back: "0.5.0 did not start, so your home went back to 0.4.2.". */
  wentBackTo: (version: string, from: string) =>
    `${version} did not start, so your home went back to ${from}.`,
  wentBack: (version: string) =>
    `${version} did not start, so your home went back to the version it had.`,
  didntFinish: "The update did not finish",
  /** What the manager said went wrong, in its words. */
  reason: (error: string) => `Reason: ${error}`,
  lastUpdate: "Last update",
  // A dev host's builds.
  noBuilds: "No builds yet. Publish one to the dev registry first.",
  builds: "Builds",
  buildCount: (count: number) =>
    plural("en", count, { one: "# build", other: "# builds" }),
  /** The row over the builds: "0.5.0-dev.12 chosen · 9 builds". */
  chosen: (version: string, count: string) => `${version} chosen · ${count}`,
  noneChosen: (count: string) => `None chosen · ${count}`,
  buildToUpdateTo: "Build to update to",
  /** When a build was made: "Built 25 Nov, 14:03". */
  built: (when: string) => `Built ${when}`,
  running: "Running",
  // After a restore from a backup.
  restoredTo: (date: string) =>
    `Restored to ${date}. All devices were signed out. People and passwords are as of that date. Check them.`,
  restoredFromBackup:
    "Restored from a backup. All devices were signed out. People and passwords are as of the backup. Check them.",
  dismiss: "Dismiss",
};
