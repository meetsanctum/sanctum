import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./step-words.en.js";

// What the chat lists for each thing the Assistant did, in German: what it
// touched first, then what it did ("Licht im Raum Kitchen ausgeschaltet"),
// as a list says it without "ich". "Im Raum" and "auf der Etage" go before a
// name, as the replies say them, since a name may not take an article.

const capitalized = (words: string) =>
  `${String(words).charAt(0).toUpperCase()}${String(words).slice(1)}`;

export const de: Words<typeof en> = {
  lights: {
    room: (room) => `Licht im Raum ${room}`,
    floor: (floor) => `Licht auf der Etage ${floor}`,
    home: "alle Lichter",
    some: (count) => `${count} Lichter`,
  },
  turnedOn: (what) => `${capitalized(what)} eingeschaltet`,
  turnedOff: (what) => `${capitalized(what)} ausgeschaltet`,
  brightened: (what) => `${capitalized(what)} heller gemacht`,
  dimmed: (what) => `${capitalized(what)} gedimmt`,
  setTo: (what, to) => `${capitalized(what)} auf ${to} gestellt`,
  changed: (what) => `${capitalized(what)} geändert`,
  checked: (what) => `${capitalized(what)} nachgesehen`,
  startedMood: (mood) => `Stimmung ${mood} gestartet`,
  ran: (name) => `${name} gestartet`,
  ranInApp: "Etwas in einer App gestartet",
  announced: "Eine Durchsage gemacht",
  history: (device) => `Verlauf von ${device} angesehen`,
  activity: (device) => `Aktivität von ${device} angesehen`,
  homeActivity: "Aktivität im Zuhause angesehen",
  checkedApp: (app) => `In ${app} nachgesehen`,
  checkedApps: "Nachgesehen, was Apps mitbringen",
  usedApp: "Eine App genutzt",

  on: "an",
  off: "aus",
  percent: (percent) => `${percent} %`,
  whites: { warm: "warmweiß", neutral: "weiß", cool: "kaltweiß" },
  colours: {
    Red: "rot",
    Orange: "orange",
    Yellow: "gelb",
    Lime: "limettengrün",
    Green: "grün",
    Cyan: "cyan",
    Blue: "blau",
    Magenta: "magenta",
  },
  targetRange: (heat, cool) => `${heat}–${cool} °C`,
  celsius: (degrees) => `${degrees} °C`,
  didntAnswer: "hat nicht geantwortet",
  notChanged: "ließ sich nicht ändern",
};
