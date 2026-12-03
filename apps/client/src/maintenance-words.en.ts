import { number, plural } from "@meetsanctum/app-sdk/words";

// What Maintenance says in English: Settings' Maintenance page with its
// batteries and updates, its row on Settings' first page, the dashboard's
// Batteries tile and a device's own line. A name in them is the device's,
// as the household has it.

const percent = (value: number) =>
  number("en", value, { style: "unit", unit: "percent" });
const devices = (count: number) =>
  plural("en", count, { one: "# device", other: "# devices" });

export const en = {
  title: "Maintenance",
  percent,
  // When a device was last heard from, after "since": yesterday, a weekday
  // this week, or a date.
  yesterday: "yesterday",
  /** A date after "since": "12 October". */
  sinceDate: (date: string) => date,
  /** What leads a quiet device's line: "Not heard from since Tuesday: try a new battery". */
  quiet: (since: string) => `Not heard from since ${since}: try a new battery`,
  lowBattery: "Battery low: replace it soon",
  /** A low battery with its charge: "Battery low, 12%: replace it soon". */
  lowBatteryAt: (charge: number) =>
    `Battery low, ${percent(charge)}: replace it soon`,
  /** Settings' row for Maintenance: "2 batteries · 1 update". */
  batteries: (count: number) =>
    plural("en", count, { one: "# battery", other: "# batteries" }),
  updates: (count: number) =>
    plural("en", count, { one: "# update", other: "# updates" }),
  // The dashboard's Batteries tile.
  tile: {
    /** A quiet device, among several: "Hall Remote hasn't been heard from since Tuesday". */
    quiet: (name: string, since: string) =>
      `${name} hasn't been heard from since ${since}`,
    /** "Hall Remote's battery is low". */
    low: (name: string) => `${name}'s battery is low`,
    /** "Hall Remote's battery is at 12%". */
    lowAt: (name: string, charge: number) =>
      `${name}'s battery is at ${percent(charge)}`,
    // Short enough for a 1 × 2 tile.
    goneQuiet: "Gone quiet",
    batteryLow: "Battery low",
    /** "Battery 12%". */
    batteryAt: (charge: number) => `Battery ${percent(charge)}`,
    // For a screen reader.
    quietLabel: (name: string, since: string) =>
      `${name} hasn't been heard from since ${since}. Its battery may be empty. Opens Maintenance`,
    lowLabel: (name: string) => `${name}'s battery is low. Opens Maintenance`,
    lowAtLabel: (name: string, charge: number) =>
      `${name}'s battery is low, ${percent(charge)}. Opens Maintenance`,
    batteries: "Batteries",
    /** Several to replace: "Replace 3". */
    replace: (count: number) => `Replace ${count}`,
    /** Several, for a screen reader, with what each says. */
    severalLabel: (count: number, said: string) =>
      `Batteries, replace ${count}: ${said}. Opens Maintenance`,
  },

  // The page's batteries.
  batteriesTitle: "Batteries",
  /** Its hint: "3 devices · lowest first". */
  batteriesHint: (count: number) => `${devices(count)} · lowest first`,
  noRoom: "No room",
  /** A new battery, by its charge before: "New battery, up from 12%". */
  newBattery: (before: number) => `New battery, up from ${percent(before)}`,
  noLongerLow: "Battery no longer low",
  notLow: "Battery not low",
  /** How long ago, after "Heard from" or "checked": "just now", "5 minutes ago". */
  ago: (minutes: number) =>
    minutes < 1
      ? "just now"
      : minutes < 60
        ? `${plural("en", minutes, { one: "# minute", other: "# minutes" })} ago`
        : `${plural("en", Math.floor(minutes / 60), { one: "# hour", other: "# hours" })} ago`,
  /** A quiet device heard from again: "Heard from 5 minutes ago". */
  heardFrom: (ago: string) => `Heard from ${ago}`,
  // A battery whose charge isn't known yet.
  chargeWithReading: "Says its charge with its next reading",
  chargeWhenPressed: "Says its charge when it's next pressed",
  chargeWhenReports: "Says its charge when it next reports",
  chargeNotKnown: "Charge not known yet",
  /** A quiet device's last charge, for a screen reader: "Last at 40%". */
  lastAt: (charge: number) => `Last at ${percent(charge)}`,
  low: "Low",
  noBatteries: "No devices on batteries yet",
  noBatteriesDetail:
    "Remotes and sensors show their charge here once they join",

  // The page's updates.
  updatesTitle: "Updates",
  upToDate: "Up to date",
  /** "Up to date, checked 5 minutes ago". */
  upToDateChecked: (ago: string) => `Up to date, checked ${ago}`,
  /** In the hint: "4 devices up to date". */
  devicesUpToDate: (count: number) => `${devices(count)} up to date`,
  /** "4 devices up to date, checked 5 minutes ago". */
  devicesUpToDateChecked: (count: number, ago: string) =>
    `${devices(count)} up to date, checked ${ago}`,
  checking: "Checking…",
  checkForUpdates: "Check for updates",
  notChecked: "Not checked yet",
  notCheckedDetail: "Check for updates to see whether new firmware is offered",
  allUpToDate: "Everything's up to date",
  allUpToDateDetail: "New firmware shows here when a device's maker offers it",
  /** A running update's menu, for a screen reader: "Porch Light: more". */
  more: (name: string) => `${name}: more`,
  /** "Firmware 1.2.3". */
  firmware: (version: string) => `Firmware ${version}`,
  cancelUpdate: "Cancel update",
  stopUpdate: "Stop update",
  // What a screen reader hears of an outcome.
  checked: "Checked for updates.",
  stopped: (name: string) => `${name}'s update is stopped.`,
  onItsWay: (name: string) => `${name}'s update is on its way.`,
};
