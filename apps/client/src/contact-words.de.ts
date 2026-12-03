import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./contact-words.en";
import { aboutText, durationText } from "./device-history-data";

// What contact sensors say in German.

const duration = (seconds: number) => durationText("de", seconds);
const times = (count: number) =>
  count === 1 ? "einmal" : `${number("de", count)}-mal`;

export const de: Words<typeof en> = {
  open: "Offen",
  closed: "Geschlossen",
  openForMinutes: (minutes) => `Seit ${number("de", minutes)} Min. offen`,
  openSince: (when) => `Seit ${when} offen`,
  openSinceYesterday: "Seit gestern offen",
  closedForMinutes: (minutes) =>
    `Seit ${number("de", minutes)} Min. geschlossen`,
  closedSince: (when) => `Seit ${when} geschlossen`,
  closedSinceYesterday: "Seit gestern geschlossen",

  offline: "Offline",
  notPaired: "Nicht gekoppelt",
  notHeardFrom: "Meldet sich nicht",
  waiting: "Wartet auf einen Messwert",

  types: {
    door: {
      title: "Türen",
      page: "Tür",
      oneOpen: "Tür offen",
      severalOpen: (count) =>
        plural("de", count, { one: "# Tür offen", other: "# Türen offen" }),
    },
    window: {
      title: "Fenster",
      page: "Fenster",
      oneOpen: "Fenster offen",
      severalOpen: (count) => `${number("de", count)} Fenster offen`,
    },
    contact: {
      title: "Kontaktsensoren",
      page: "Kontakt",
      oneOpen: "Kontaktsensor offen",
      severalOpen: (count) =>
        plural("de", count, {
          one: "# Kontaktsensor offen",
          other: "# Kontaktsensoren offen",
        }),
    },
  },
  countOpen: (count) => `${number("de", count)} offen`,
  countClosed: (count) => `${number("de", count)} geschlossen`,
  allClosed: "Alle geschlossen",
  noReadings: "Keine Messwerte",
  countNotKnown: (count) => `${number("de", count)} unbekannt`,

  band: "Offen und geschlossen in den letzten 24 Stunden",
  openedEachDay: "Wie oft pro Tag geöffnet",
  openEachDay: "Wie lange pro Tag offen",
  notOpened: "Nicht geöffnet",
  notOpen: "Nicht offen",
  openFor: (duration) => `${duration} offen`,
  openedTimes: (count) =>
    count === 1 ? "Einmal geöffnet" : `${number("de", count)}-mal geöffnet`,
  openedTimesSpoken: (count) => `${times(count)} geöffnet`,

  notOpenedInDay: "In den letzten 24 Stunden nicht geöffnet",
  notSeenOpenInDay: "In den letzten 24 Stunden nicht offen gesehen",
  openWholeTime: "Die ganze Zeit offen",
  openInAll: (seconds) => `Insgesamt ${duration(seconds)} offen`,
  openInAllUntil: (seconds, until) =>
    `Insgesamt ${duration(seconds)} offen, bis ${until}`,
  openedNow: (count, seconds, since) =>
    `${count === 1 ? "Einmal" : `${number("de", count)}-mal`} geöffnet, insgesamt ${duration(seconds)}, diesmal seit ${since}`,
  openedLast: (count, seconds, last) =>
    `${count === 1 ? "Einmal" : `${number("de", count)}-mal`} geöffnet, insgesamt ${duration(seconds)}, zuletzt um ${last}`,

  openADay: (seconds) => `Pro Tag ${aboutText("de", seconds)} offen`,
  openToday: (seconds) => `Heute ${duration(seconds)} offen`,
  notOpenedWeek: {
    allWeek: "Die ganze Woche nicht geöffnet",
    today: "Heute nicht geöffnet",
    since: (day) => `Seit ${day} nicht geöffnet`,
  },
  notSeenOpenWeek: {
    allWeek: "Die ganze Woche nicht offen gesehen",
    today: "Heute nicht offen gesehen",
    since: (day) => `Seit ${day} nicht offen gesehen`,
  },
  openedADay: (count) => `Etwa ${times(count)} pro Tag geöffnet`,
  openedTimesIn: {
    thisWeek: (count) => `Diese Woche ${times(count)} geöffnet`,
    today: (count) => `Heute ${times(count)} geöffnet`,
    since: (count, day) => `Seit ${day} ${times(count)} geöffnet`,
  },
};
