import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./firmware-words.en";

// What a device's firmware and its checks say in German.

const percent = (value: number) =>
  number("de", value / 100, { style: "percent" });

export const de: Words<typeof en> = {
  updatingStarting: "Wird aktualisiert · startet",
  updating: (value) => `Wird aktualisiert · ${percent(value)}`,
  updatingUnderAMinute: (value) =>
    `Wird aktualisiert · ${percent(value)} · noch weniger als eine Minute`,
  updatingMinutes: (value, minutes) =>
    plural("de", minutes, {
      one: `Wird aktualisiert · ${percent(value)} · noch etwa # Minute`,
      other: `Wird aktualisiert · ${percent(value)} · noch etwa # Minuten`,
    }),
  updatingHours: (value, hours) =>
    plural("de", hours, {
      one: `Wird aktualisiert · ${percent(value)} · noch etwa # Stunde`,
      other: `Wird aktualisiert · ${percent(value)} · noch etwa # Stunden`,
    }),
  waiting: "Wird aktualisiert, sobald es aufwacht",
  failed: (problem) =>
    problem === null
      ? "Das Update wurde nicht abgeschlossen: Es hat mittendrin aufgehört."
      : `Das Update wurde nicht abgeschlossen: ${problem}`,
  available: "Update verfügbar",
  availableOnce: (name) => `Update verfügbar, sobald ${name} fertig ist`,
  updated: {
    justNow: "Gerade eben aktualisiert",
    minutes: (minutes) =>
      plural("de", minutes, {
        one: "Vor # Minute aktualisiert",
        other: "Vor # Minuten aktualisiert",
      }),
    hours: (hours) =>
      plural("de", hours, {
        one: "Vor # Stunde aktualisiert",
        other: "Vor # Stunden aktualisiert",
      }),
  },
  upToDate: {
    justNow: "Aktuell, gerade eben geprüft",
    minutes: (minutes) =>
      plural("de", minutes, {
        one: "Aktuell, vor # Minute geprüft",
        other: "Aktuell, vor # Minuten geprüft",
      }),
    hours: (hours) =>
      plural("de", hours, {
        one: "Aktuell, vor # Stunde geprüft",
        other: "Aktuell, vor # Stunden geprüft",
      }),
  },
  checkingUpdate: "Suche nach Update …",
  checkingConnection: "Verbindung wird geprüft …",
  noAnswer:
    "Keine Verbindung: Es hat nicht geantwortet. Prüf, ob es eingeschaltet und in Reichweite ist.",
  connected: (seconds) =>
    seconds === 1
      ? "Verbunden, hat in 1 Sekunde geantwortet"
      : `Verbunden, hat in ${number("de", seconds)} Sekunden geantwortet`,
  update: "Aktualisieren",
  tryAgain: "Erneut versuchen",
  sleepsBetweenPresses: "Es schläft zwischen den Tastendrücken",
  sleepsBetweenReadings: "Es schläft zwischen den Messungen",
  cantBeAsked: "Es kann nicht gefragt werden, wie es ihm geht",
  noUpdates: "Dafür werden keine Updates angeboten",
  notRunning: (app) =>
    app === null ? "Seine App läuft nicht." : `${app} läuft nicht.`,
  checkStatus:
    "Prüf den Firmware-Status dieses Geräts, bevor du es erneut versuchst.",
  notNow: "Das geht gerade nicht. Versuch es gleich noch einmal.",
  noTimelyAnswer: (app) =>
    `${app ?? "Seine App"} hat nicht rechtzeitig geantwortet. Versuch es gleich noch einmal.`,
  appFailed: (app) =>
    `${app ?? "Seine App"} hatte ein Problem. Versuch es gleich noch einmal.`,
  notChecked: (name) => `${name} wurde nicht auf Updates geprüft`,
  notStopped: (name) => `Das Update von ${name} wurde nicht gestoppt`,
  dialog: {
    title: (name) => `${name} aktualisieren?`,
    titleAgain: (name) => `${name} erneut aktualisieren?`,
    lastTime: (problem) =>
      problem === null
        ? "Beim letzten Mal wurde es nicht abgeschlossen: Es hat mittendrin aufgehört."
        : `Beim letzten Mal wurde es nicht abgeschlossen: ${problem}`,
    sleeps:
      "Es schläft, deshalb beginnt das Update, wenn es das nächste Mal aufwacht. Das kann einen Tag dauern.",
    sleepsBetweenPresses:
      "Es schläft zwischen den Tastendrücken, deshalb beginnt das Update, wenn es das nächste Mal aufwacht. Das kann einen Tag dauern. Ein Druck auf eine seiner Tasten weckt es früher.",
    thenItWorks:
      "Danach dauert es eine Stunde oder länger, und es funktioniert in der Zwischenzeit wie gewohnt.",
    thenButtonsWork:
      "Danach dauert es eine Stunde oder länger, und seine Tasten funktionieren in der Zwischenzeit wie gewohnt.",
    slow: "Das dauert: Es kann eine Stunde oder länger brauchen. Es funktioniert in der Zwischenzeit wie gewohnt und startet am Ende einmal neu, sodass es sich kurz ausschalten kann.",
    slowLight:
      "Das dauert: Es kann eine Stunde oder länger brauchen. Das Licht funktioniert in der Zwischenzeit wie gewohnt und startet am Ende einmal neu, sodass es kurz ausgehen oder blinken kann.",
    keepOn:
      "Lass es eingeschaltet. Wenn es den Strom verliert, behält es seine aktuelle Firmware und du kannst es erneut versuchen.",
    notStarted: (name) => `Das Update von ${name} wurde nicht gestartet`,
    cancel: "Abbrechen",
    starting: "Wird gestartet …",
    update: "Aktualisieren",
    updateWhenItWakes: "Aktualisieren, sobald es aufwacht",
  },
};
