import { plural } from "@meetsanctum/app-sdk/words";

import { historyWords } from "./device-history-words";

// What motion sensors say in English: on a sensor's tile, in a room's line,
// in the home's status, on a sensor's Motion page with its day and week,
// and in its Motion settings. Days and times in them are the home clock's,
// in the same language.

const history = historyWords.en;

export const en = {
  motionNow: "Motion now",
  quiet: "Quiet",
  /** Quiet for less than an hour: "Quiet for 12 min". */
  quietForMinutes: (minutes: number) => `Quiet for ${minutes} min`,
  /** Since a time today or a day before yesterday: "Quiet since 13:56", "Quiet since Mon 3 Nov". */
  quietSince: (when: string) => `Quiet since ${when}`,
  quietSinceYesterday: "Quiet since yesterday",
  /** Two rooms with motion, in the home's status: "Office and Hall". */
  twoRooms: (first: string, second: string) => `${first} and ${second}`,
  /** More rooms with motion than the status names: "3 rooms". */
  rooms: (count: number) =>
    plural("en", count, { one: "# room", other: "# rooms" }),

  // A sensor's Motion page.
  offline: "Offline",
  waiting: "Waiting for a reading",
  band: "Motion over the last 24 hours",
  eachDay: "How long there was motion each day",
  noMotion: "No motion",
  /** A day's time in a screen reader's list: "14 min of motion". */
  ofMotion: (duration: string) => `${duration} of motion`,
  noMotionInDay: "No motion in the last 24 hours",
  /** Motion now: "6 h 29 min of motion, this time since 13:50". */
  motionSince: (seconds: number, since: string) =>
    `${history.durationAlone(seconds)} of motion, this time since ${since}`,
  /** "6 h 29 min of motion, the last at 13:56". */
  motionLast: (seconds: number, last: string) =>
    `${history.durationAlone(seconds)} of motion, the last at ${last}`,
  /** The band's readout while it saw motion. */
  motion: "Motion",
  noMotionWeek: {
    allWeek: "No motion all week",
    today: "No motion today",
    /** "No motion since Mon". */
    since: (day: string) => `No motion since ${day}`,
  },

  // Its Motion settings.
  settings: "Motion settings",
  /** Under the title, with the sensor's name: "Hall Sensor. Each change is sent to it at once." */
  settingsAbout: (name: string) =>
    `${name}. Each change is sent to it at once.`,
  sensitivity: "Sensitivity",
  sensitivityHint:
    "Higher notices smaller movements, from further away, and pets too.",
  sensitivities: {
    low: "Low",
    medium: "Medium",
    high: "High",
    very_high: "Very high",
    max: "Highest",
  },
  clearAfter: "Says no motion after",
  clearAfterHint:
    "How long after the last movement it stops saying Motion now. Automations can wait longer.",
  /** Where the sensor can't wait as little as the shortest choice: its least. */
  clearAfterHintAtLeast: (least: string) =>
    `How long after the last movement it stops saying Motion now. It can't say no motion sooner than ${least}.`,
  hours: (count: number) =>
    plural("en", count, { one: "# hour", other: "# hours" }),
  minutes: (count: number) =>
    plural("en", count, { one: "# minute", other: "# minutes" }),
  seconds: (count: number) =>
    plural("en", count, { one: "# second", other: "# seconds" }),
  notKnown: "Not known",
  indicator: "Blink on motion",
  indicatorHint: "Its light blinks each time it sees motion.",
  done: "Done",
  tryAgain: "Try again",
  sending: "Sending…",
  waitingToWake: "Waiting for it to wake. Press its button to send it now.",
  // What a screen reader hears once the sensor has a change.
  /** "Sensitivity set to High." */
  sensitivitySet: (level: string) => `Sensitivity set to ${level}.`,
  /** "It says no motion after 2 minutes." */
  clearAfterSet: (after: string) => `It says no motion after ${after}.`,
  blinks: "It blinks on motion.",
  noLongerBlinks: "It no longer blinks on motion.",
  // A change the sensor didn't take, by what it asked.
  /** "It didn't take High." */
  notTaken: (asked: string) => `It didn't take ${asked}.`,
  /** "It didn't take High, so it stays on Low." */
  notTakenStays: (asked: string, was: string) =>
    `It didn't take ${asked}, so it stays on ${was}.`,
  didntStartBlinking: "It didn't start blinking on motion.",
  didntStopBlinking: "It didn't stop blinking on motion.",
  /** After a change a sensor that sleeps didn't take. */
  pressThenTryAgain: "Press its button, then try again.",
  /** "Zigbee isn't running." */
  appNotRunning: (app: string) => `${app} isn't running.`,
  itsAppNotRunning: "Its app isn't running.",
  cantTake: "It can't take that.",
  didntAnswer: "It didn't answer.",
};
