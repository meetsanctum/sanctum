import { productName } from "./brand";
import { en as titles } from "./settings-title-words.en";

// What a device's History says in English: a light's or a switch's, and
// the parts every device's history shares, such as how long something
// lasted. A time or a day in them is the home clock's, in English.

// A length of time inside a line: "5 h 20 min", "45 min", "under a minute".
function duration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "under a minute";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

// About how long, near enough to read at a glance: "about 40 min".
function about(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `about ${minutes} min`;
  return `about ${Math.round(seconds / 3600)} h`;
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
  durationAlone: (seconds: number) =>
    Math.round(seconds / 60) < 1 ? "Under a minute" : duration(seconds),
  /** About how long, inside a line: "about 40 min". */
  about,
  /** About how long a day, as a week's headline: "About 40 min a day". */
  aboutADay: (seconds: number) =>
    Math.round(seconds / 60) < 1
      ? "Under a minute a day"
      : Math.round(seconds / 60) < 60
        ? `About ${Math.round(seconds / 60)} min a day`
        : `About ${Math.round(seconds / 3600)} h a day`,
  /** How long today, as a week's headline: "14 min today". */
  durationToday: (seconds: number) =>
    Math.round(seconds / 60) < 1
      ? "Under a minute today"
      : `${duration(seconds)} today`,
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
    aDay: (seconds: number) =>
      Math.round(seconds / 60) < 1
        ? "Under a minute a day"
        : `${duration(seconds)} a day`,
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
};
