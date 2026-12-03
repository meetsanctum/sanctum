import { aboutText, durationText } from "./device-history-data";

// What contact sensors say in English: on a sensor's tile, in a room's line,
// in the home's status, on Security's summary cards, and on a sensor's
// Contact page with its day and week. Days and times in them are the home
// clock's, in the same language.

const duration = (seconds: number) => durationText("en", seconds);
const openedTimes = (count: number) =>
  count === 1 ? "Opened once" : `Opened ${count} times`;

export const en = {
  open: "Open",
  closed: "Closed",
  /** Open for less than an hour: "Open for 12 min". */
  openForMinutes: (minutes: number) => `Open for ${minutes} min`,
  /** Since a time today or a day before yesterday: "Open since 13:56", "Open since Mon 3 Nov". */
  openSince: (when: string) => `Open since ${when}`,
  openSinceYesterday: "Open since yesterday",
  closedForMinutes: (minutes: number) => `Closed for ${minutes} min`,
  closedSince: (when: string) => `Closed since ${when}`,
  closedSinceYesterday: "Closed since yesterday",

  // What a sensor's page says while nothing is known of it.
  offline: "Offline",
  notPaired: "Not paired",
  notHeardFrom: "Not heard from",
  waiting: "Waiting for a reading",

  // What each type's card and a sensor's page are called, and a room's line
  // while those that are open are all of it.
  types: {
    door: {
      title: "Doors",
      page: "Door",
      oneOpen: "Door open",
      severalOpen: (count: number) => `${count} doors open`,
    },
    window: {
      title: "Windows",
      page: "Window",
      oneOpen: "Window open",
      severalOpen: (count: number) => `${count} windows open`,
    },
    contact: {
      title: "Contact Sensors",
      page: "Contact",
      oneOpen: "Contact sensor open",
      severalOpen: (count: number) => `${count} contact sensors open`,
    },
  },
  /** How many are open, in the home's status or a room's line: "2 open". */
  countOpen: (count: number) => `${count} open`,
  /** How many are closed while others are not known: "2 closed". */
  countClosed: (count: number) => `${count} closed`,
  allClosed: "All closed",
  noReadings: "No readings",
  /** Under a summary card's count: "1 not known". */
  countNotKnown: (count: number) => `${count} not known`,

  // A sensor's Contact page.
  band: "Open and closed over the last 24 hours",
  openedEachDay: "How often it was opened each day",
  openEachDay: "How long it was open each day",
  notOpened: "Not opened",
  notOpen: "Not open",
  /** A day's time in a screen reader's list: "open for 14 min". */
  openFor: (duration: string) => `open for ${duration}`,
  /** How often it opened, as a column's readout says it: "Opened 4 times". */
  openedTimes,
  /** The same, in a screen reader's list: "opened 4 times". */
  openedTimesSpoken: (count: number) =>
    count === 1 ? "opened once" : `opened ${count} times`,

  // The line under "Last 24 hours".
  notOpenedInDay: "Not opened in the last 24 hours",
  notSeenOpenInDay: "Not seen open in the last 24 hours",
  openWholeTime: "Open the whole time",
  /** Open now, with no opening seen: "Open 14 min in all". */
  openInAll: (seconds: number) => `Open ${duration(seconds)} in all`,
  /** "Open 14 min in all, until 13:52". */
  openInAllUntil: (seconds: number, until: string) =>
    `Open ${duration(seconds)} in all, until ${until}`,
  /** "Opened 6 times, 14 min in all, this time since 13:52". */
  openedNow: (count: number, seconds: number, since: string) =>
    `${openedTimes(count)}, ${duration(seconds)} in all, this time since ${since}`,
  /** "Opened 6 times, 14 min in all, the last at 13:52". */
  openedLast: (count: number, seconds: number, last: string) =>
    `${openedTimes(count)}, ${duration(seconds)} in all, the last at ${last}`,

  // What the last 7 days come to.
  /** About how long a day: "Open about 40 min a day". */
  openADay: (seconds: number) => `Open ${aboutText("en", seconds)} a day`,
  /** Until a day has ended: "Open for 14 min today". */
  openToday: (seconds: number) => `Open for ${duration(seconds)} today`,
  notOpenedWeek: {
    allWeek: "Not opened all week",
    today: "Not opened today",
    /** "Not opened since Mon". */
    since: (day: string) => `Not opened since ${day}`,
  },
  notSeenOpenWeek: {
    allWeek: "Not seen open all week",
    today: "Not seen open today",
    since: (day: string) => `Not seen open since ${day}`,
  },
  /** A door's: "Opened about 6 times a day". */
  openedADay: (count: number) =>
    count === 1
      ? "Opened about once a day"
      : `Opened about ${count} times a day`,
  openedTimesIn: {
    /** "Opened 3 times this week". */
    thisWeek: (count: number) => `${openedTimes(count)} this week`,
    today: (count: number) => `${openedTimes(count)} today`,
    /** "Opened 3 times since Mon". */
    since: (count: number, day: string) => `${openedTimes(count)} since ${day}`,
  },
};
