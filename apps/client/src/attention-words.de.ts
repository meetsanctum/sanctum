import { plural, type Words } from "@meetsanctum/app-sdk/words";

import { stoppedAfterFailures } from "./app-state-words.de";
import type { en } from "./attention-words.en";
import { productName } from "./brand";

// What needs attention says in German.

export const de: Words<typeof en> = {
  apps: {
    notRunningRestart: `Läuft nicht: Starte ${productName} neu, um sie zu starten`,
    notRunningGivenUp: `Läuft nicht: ${stoppedAfterFailures}`,
    waitingSince: (waiting, time) =>
      `${waiting} seit ${time}. Sie startet von selbst, sobald sie kann`,
    paused: (permission) =>
      permission
        ? `Pausiert: Die App braucht die Berechtigung „${permission}“`
        : "Pausiert: Eine erforderliche Berechtigung ist ausgeschaltet",
  },
  spokenApps: {
    notRunning: (app) => `${app} läuft nicht`,
    versionWaiting: (app, version) => `${app} ${version} wartet`,
    wentBack: (app, version) => `${app} ist zu ${version} zurückgekehrt`,
    waiting: (app) => `${app} wartet`,
    paused: (app) => `${app} ist pausiert`,
  },
  somethingWrong: "Damit stimmt etwas nicht",
  lead: {
    left: "Nicht mehr gekoppelt: Füge es erneut hinzu oder entferne es",
    offline: "Offline: Prüfe, ob es eingeschaltet und in Reichweite ist",
    off: "Aus: Schalte es ein",
    room: "Noch kein Raum: Wähle einen",
  },
  offSince: (time) => `Aus seit ${time}: Schalte es ein`,
  following: {
    left: "Nicht mehr gekoppelt",
    offline: "Offline",
    off: "Aus",
    room: "Noch kein Raum",
  },
  short: {
    left: "Nicht gekoppelt",
    repair: "Reparatur nötig",
    notWorking: "Funktioniert nicht",
    offline: "Offline",
    off: "Aus",
    room: "Kein Raum",
  },
  spokenDevices: {
    left: (device) => `${device} ist nicht mehr gekoppelt`,
    problem: (device, problem) => `${device}: ${problem}`,
    offline: (device) => `${device} ist offline`,
    off: (device) => `${device} ist aus`,
    room: (device) => `${device} hat keinen Raum`,
  },
  tile: {
    title: "Aufmerksamkeit",
    notRunning: "Läuft nicht",
    versionWaits: (version) => `${version} wartet`,
    backOn: (version) => `Wieder auf ${version}`,
    problems: (count) =>
      plural("de", count, { one: "# Problem", other: "# Probleme" }),
    hostProblems: (problems) => `${productName}: ${problems}`,
    apps: (count) => plural("de", count, { one: "# App", other: "# Apps" }),
    devices: (count) =>
      plural("de", count, { one: "# Gerät", other: "# Geräte" }),
    label: (count, spoken) => `Aufmerksamkeit, ${count}: ${spoken}`,
  },
};
