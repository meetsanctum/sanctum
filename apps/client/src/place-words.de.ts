import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./place-words.en";

// What room and category pages say in German, and what of them Home and
// the sidebar show.

const percent = (value: number) =>
  number("de", value, { style: "unit", unit: "percent" });

export const de: Words<typeof en> = {
  noReadings: "Keine Messwerte",
  playingCount: (count) =>
    plural("de", count, { one: "# spielt", other: "# spielen" }),
  notPlaying: "Keine Wiedergabe",
  unknownCount: (count) => `${count} unbekannt`,
  offlineCount: (count) => `${count} offline`,
  statusLabel: (title, status) => `${title}, ${status}`,
  roomStatus: (room, said) => `${room}: ${said}`,

  summary: (category) => `${category}: Übersicht`,
  notKnown: (count) => `${count} unbekannt`,

  allOff: "Alle aus",
  turnOffLights: "Licht ausschalten",
  turnOffCount: (count) =>
    plural("de", count, {
      one: "# Licht ausschalten",
      other: "# Lichter ausschalten",
    }),
  turnedOff: "Licht ausgeschaltet",
  notTurnedOff: (count) =>
    plural("de", count, {
      one: "# Licht wurde nicht ausgeschaltet",
      other: "# Lichter wurden nicht ausgeschaltet",
    }),
  couldNotTurnOff: "Das Licht konnte nicht ausgeschaltet werden",

  lightsIn: (room) => `Licht in ${room}`,
  lightsOn: (floor) => `Licht auf Etage ${floor}`,
  turnOnLights: "Licht einschalten",
  turnOnLightsIn: (room) => `Licht in ${room} einschalten`,
  turnOffLightsIn: (room) => `Licht in ${room} ausschalten`,
  level: (level) => percent(level),
  allOn: (on) => `${on} an`,
  someOn: (on, of) => `${on} von ${of} an`,
  allOnAt: (on, level) => `${on} an · ${percent(level)}`,
  someOnAt: (on, of, level) => `${on} von ${of} an · ${percent(level)}`,
  power: "Ein/Aus",

  // "Bewegung in den letzten 24 Stunden" is wider than the rooms' names
  // column the heading sits over.
  motionLastDay: "Bewegung, letzte 24 Stunden",
  motionRow: (room, status, day) => `${room}, ${status}. ${day}`,

  looksIn: (room) => `Lichtstimmungen in ${room}`,
  lookIn: (look, room) => `${look} in ${room}`,
  lookInWhile: (look, room, state) => `${look} in ${room}: ${state}`,
};
