import { number } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import { en as titles } from "./settings-title-words.en";

// What a device's History says in English: a light's or a switch's, and
// the parts every device's history shares, such as how long something
// lasted. A time or a day in them is the home clock's, in English.

// A length of time in figures. Anything under a rounded minute needs words.
function durationFigure(seconds: number, precision: "exact" | "approximate") {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return undefined;
  if (minutes < 60) return `${minutes} min`;
  if (precision === "approximate") return `${Math.round(seconds / 3600)} h`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

function duration(seconds: number) {
  return durationFigure(seconds, "exact") ?? "under a minute";
}

function durationAlone(seconds: number) {
  return durationFigure(seconds, "exact") ?? "Under a minute";
}

// An amount of energy, as near as reads at a glance: "0.75", "2.4", "18".
const kWh = (amount: number) =>
  number("en", amount, {
    maximumFractionDigits: amount < 1 ? 2 : amount < 10 ? 1 : 0,
  });

// About how long, near enough to read at a glance: "about 40 min".
function about(seconds: number) {
  const figure = durationFigure(seconds, "approximate");
  return figure === undefined ? "under a minute" : `about ${figure}`;
}

export const en = {
  lastDay: "Last 24 hours",
  lastWeek: "Last 7 days",
  history: "History",
  /** A device whose history the household doesn't keep. */
  notKept: `${productName} doesn't keep this device's history. You can change that in ${titles.settings} → ${titles.devices}.`,
  cantRead: "Its history can't be read right now.",
  /** What a span is while offline, or while nothing is known of it. */
  offline: "Offline",
  notKnown: "Not known",
  notKnownYet: "Not known yet",
  /** A length of time inside a line, in seconds: "5 h 20 min". */
  duration,
  /** A length of time on its own, as a readout or a line's start: "Under a minute". */
  durationAlone,
  /** About how long, inside a line: "about 40 min". */
  about,
  /** About how long a day, as a week's headline: "About 40 min a day". */
  aboutADay: (seconds: number) => {
    const figure = durationFigure(seconds, "approximate");
    return figure === undefined
      ? "Under a minute a day"
      : `About ${figure} a day`;
  },
  /** How long today, as a week's headline: "14 min today". */
  durationToday: (seconds: number) => `${durationAlone(seconds)} today`,
  /** A span's times running on until now: "09:05–now". */
  untilNow: (from: string) => `${from}–now`,
  // What else a span is, as a light's or a switch's strip says it.
  span: {
    off: "Off",
    on: "On",
    /** A dimmable light's brightness: "40%". */
    level: (percent: number) => `${percent}%`,
  },
  // What the last 24 hours come to.
  day: {
    onFor: (seconds: number) => `On for ${duration(seconds)}`,
    offSince: (time: string) => `Off since ${time}`,
    offWholeTime: "Off the whole time",
  },
  // What the last 7 days come to.
  week: {
    /** A day's average over the days that have ended: "5 h 20 min a day". */
    aDay: (seconds: number) => `${durationAlone(seconds)} a day`,
    onToday: (seconds: number) => `On for ${duration(seconds)} today`,
    offAllWeek: "Off all week",
    offToday: "Off today",
    /** Off since a day of the week: "Off since Wed". */
    offSince: (day: string) => `Off since ${day}`,
  },
  // A light's or a switch's week of columns.
  columns: {
    label: "How long it was on each day",
    none: "Off",
    spoken: (duration: string) => `on for ${duration}`,
  },
  // A plug that counts the energy it uses: a week of columns, a day's kWh.
  energy: {
    title: "Energy",
    today: (amount: number) => `${kWh(amount)} kWh today`,
    label: "How much energy it used each day",
    amount: (amount: number) => `${kWh(amount)} kWh`,
  },
};
