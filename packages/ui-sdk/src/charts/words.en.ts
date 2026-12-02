import { number } from "@meetsanctum/app-sdk/words";

// What Sanctum's charts say of themselves in English, where a page says
// nothing of its own.

export const en = {
  now: "Now",
  today: "Today",
  notKnown: "Not known",
  on: "On",
  off: "Off",
  /** A level, as a strip's span or its top: 40%. */
  level: (percent: number) => number("en", percent / 100, { style: "percent" }),
  /** A span that lasts until now: 09:05–now. */
  untilNow: (from: string) => `${from}–now`,
  /** A span in a screen reader's list: 09:05 to 10:40: On. */
  span: (from: string, to: string, what: string) => `${from} to ${to}: ${what}`,
  /** A day's line chart, for a screen reader. */
  overDay: (name: string) => `${name} over the last 24 hours`,
  brightnessOverDay: "Brightness over the last 24 hours",
  onAndOffOverDay: "On and off over the last 24 hours",
  /** A line chart over days, for a screen reader. */
  eachDay: (name: string) => `${name} each day`,
  /** A week's ranges, for a screen reader. */
  rangesEachDay: (name: string) => `${name}, each day's lowest and highest`,
};
