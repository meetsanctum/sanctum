import { number, plural } from "@meetsanctum/app-sdk/words";

// What a device's firmware and its checks say in English, in Settings →
// Devices, Maintenance and Needs attention: what a device's line says of an
// update and a check, its menu's reasons a check can't run, why a firmware
// action didn't go through, and the dialog that asks before an update
// starts. A name in them is a device's or an app's.

// A driver's reason inside an English line, after a colon, as English
// starts the rest of a sentence: "it stopped partway."
const reason = (problem: string | null) =>
  problem === null
    ? "it stopped partway."
    : String(problem).charAt(0).toLowerCase() + String(problem).slice(1);

export const en = {
  // An update under way, with its progress in percent.
  updatingStarting: "Updating · starting",
  updating: (percent: number) => `Updating · ${percent}%`,
  updatingUnderAMinute: (percent: number) =>
    `Updating · ${percent}% · less than a minute left`,
  updatingMinutes: (percent: number, minutes: number) =>
    plural("en", minutes, {
      one: `Updating · ${percent}% · about # minute left`,
      other: `Updating · ${percent}% · about # minutes left`,
    }),
  updatingHours: (percent: number, hours: number) =>
    plural("en", hours, {
      one: `Updating · ${percent}% · about # hour left`,
      other: `Updating · ${percent}% · about # hours left`,
    }),
  waiting: "Updates when it wakes",
  /** An update that failed, with its driver's reason, if it gave one. */
  failed: (problem: string | null) =>
    `The update didn't finish: ${reason(problem)}`,
  available: "Update available",
  /** While another device of its driver updates, by that one's name. */
  availableOnce: (name: string) => `Update available once ${name} has finished`,
  /** A device updated within the day. */
  updated: {
    justNow: "Updated just now",
    minutes: (minutes: number) =>
      plural("en", minutes, {
        one: "Updated # minute ago",
        other: "Updated # minutes ago",
      }),
    hours: (hours: number) =>
      plural("en", hours, {
        one: "Updated # hour ago",
        other: "Updated # hours ago",
      }),
  },
  /** A device found up to date by a check run here. */
  upToDate: {
    justNow: "Up to date, checked just now",
    minutes: (minutes: number) =>
      plural("en", minutes, {
        one: "Up to date, checked # minute ago",
        other: "Up to date, checked # minutes ago",
      }),
    hours: (hours: number) =>
      plural("en", hours, {
        one: "Up to date, checked # hour ago",
        other: "Up to date, checked # hours ago",
      }),
  },
  checkingUpdate: "Checking for an update…",
  checkingConnection: "Checking connection…",
  noAnswer:
    "No connection: it didn't answer. Check it's switched on and in range.",
  /** How long it took to answer, in seconds: "Connected, answered in 0.2 seconds". */
  connected: (seconds: number) =>
    seconds === 1
      ? "Connected, answered in 1 second"
      : `Connected, answered in ${number("en", seconds)} seconds`,
  // The row's own button.
  update: "Update",
  tryAgain: "Try again",
  // Why a check in a device's menu can't run.
  sleepsBetweenPresses: "It sleeps between presses",
  sleepsBetweenReadings: "It sleeps between readings",
  cantBeAsked: "It can't be asked how it is",
  noUpdates: "No updates are offered for it",
  // Why a firmware action didn't go through, by its app's name, if known.
  notRunning: (app: string | null) => `${app ?? "Its app"} isn't running.`,
  checkStatus: "Check this device's firmware status before trying again.",
  notNow: "It can't be done right now. Try again in a moment.",
  noTimelyAnswer: (app: string | null) =>
    `${app ?? "Its app"} didn't answer in time. Try again in a moment.`,
  appFailed: (app: string | null) =>
    `${app ?? "Its app"} ran into a problem. Try again in a moment.`,
  notChecked: (name: string) => `${name} wasn't checked for an update`,
  notStopped: (name: string) => `${name}'s update didn't stop`,
  // The dialog that asks before an update starts.
  dialog: {
    title: (name: string) => `Update ${name}?`,
    titleAgain: (name: string) => `Update ${name} again?`,
    /** After an update that failed, with its driver's reason, if it gave one. */
    lastTime: (problem: string | null) =>
      `Last time it didn't finish: ${reason(problem)}`,
    sleeps:
      "It sleeps, so the update starts when it next wakes, which can take a day.",
    sleepsBetweenPresses:
      "It sleeps between presses, so the update starts when it next wakes, which can take a day. Pressing one of its buttons wakes it sooner.",
    thenItWorks:
      "Then it takes an hour or more, and it works as usual meanwhile.",
    thenButtonsWork:
      "Then it takes an hour or more, and its buttons work as usual meanwhile.",
    slow: "This is slow: it can take an hour or more. It works as usual meanwhile, then restarts once at the end, so it may switch off for a moment.",
    slowLight:
      "This is slow: it can take an hour or more. The light works as usual meanwhile, then restarts once at the end, so it may go off or flash for a moment.",
    keepOn:
      "Keep it switched on. If it loses power, it keeps its current firmware and you can try again.",
    notStarted: (name: string) => `${name}'s update didn't start`,
    cancel: "Cancel",
    starting: "Starting…",
    update: "Update",
    updateWhenItWakes: "Update when it wakes",
  },
};
