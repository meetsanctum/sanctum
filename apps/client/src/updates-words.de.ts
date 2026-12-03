import { plural, type Words } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import type { en } from "./updates-words.en";

// What System's Updates card says in German.

const confirmText = (back: string) =>
  `${productName} sichert die Daten deines Zuhauses und startet dann mit der neuen Version neu. Die Steuerung ist für ein bis zwei Minuten nicht verfügbar. Startet die neue Version nicht, kehrt ${productName} von selbst zu ${back} zurück.`;

export const de: Words<typeof en> = {
  title: "Updates",
  dayAndTime: (day, time) => `${day}, ${time}`,
  channels: {
    stable: "Stable-Kanal",
    edge: "Edge-Kanal",
    dev: "Dev-Kanal",
  },
  version: "Version",
  notKnown: "Gerade nicht bekannt",
  waiting: `Warte auf Antwort von ${productName} …`,
  updatesToNewest: {
    stable: "Aktualisiert auf die neueste Stable-Version.",
    edge: "Aktualisiert auf die neueste Edge-Version.",
    dev: "Aktualisiert auf die neueste Dev-Version.",
  },
  update: "Aktualisieren",
  updateTo: (version) => `Auf ${version} aktualisieren`,
  problems: {
    busy: "Es läuft bereits ein anderes Update.",
    invalidVersion: `${productName} kann nicht auf diese Version aktualisieren.`,
    noAnswer: `${productName} hat nicht geantwortet. Prüf, ob es eingeschaltet ist, und versuch es dann noch einmal.`,
    away: `${productName} hat nicht geantwortet. Es fragt alle paar Sekunden erneut nach.`,
  },
  didntStart: "Das Update wurde nicht gestartet",
  versionsDidntLoad: "Die Versionen wurden nicht geladen",
  confirmTo: (version) => `Auf ${version} aktualisieren?`,
  confirmNewest: {
    stable: "Auf die neueste Stable-Version aktualisieren?",
    edge: "Auf die neueste Edge-Version aktualisieren?",
    dev: "Auf die neueste Dev-Version aktualisieren?",
  },
  confirmText: (current) => confirmText(current),
  confirmTextWithoutVersion: confirmText("dieser"),
  cancel: "Abbrechen",
  steps: {
    download: (version) => `${version} wird geladen`,
    backup: "Daten deines Zuhauses werden gesichert",
    restart: "Neue Version wird gestartet",
    check: "Es wird geprüft, ob sie funktioniert",
    finish: "Wird abgeschlossen",
  },
  updatingTo: (version) => `Aktualisierung auf ${version}`,
  goingBackTo: (version) => `Zurück zu ${version}`,
  goingBackToPrevious: "Zurück zur vorherigen Version",
  updatedTo: (version) => `Auf ${version} aktualisiert`,
  upToDate: "Bereits auf dem neuesten Stand",
  rolledBack: "Das Update wurde zurückgenommen",
  wentBackTo: (version, from) =>
    `${version} ist nicht gestartet, deshalb ist ${productName} zu ${from} zurückgekehrt.`,
  wentBack: (version) =>
    `${version} ist nicht gestartet, deshalb ist ${productName} zur vorherigen Version zurückgekehrt.`,
  didntFinish: "Das Update wurde nicht abgeschlossen",
  reason: (error) => `Grund: ${error}`,
  lastUpdate: "Letztes Update",
  noBuilds:
    "Noch keine Builds. Veröffentliche zuerst einen in der Dev-Registry.",
  builds: "Builds",
  buildCount: (count) =>
    plural("de", count, { one: "# Build", other: "# Builds" }),
  chosen: (version, count) => `${version} ausgewählt · ${count}`,
  noneChosen: (count) => `Keiner ausgewählt · ${count}`,
  buildToUpdateTo: "Build für das Update",
  built: (when) => `Erstellt am ${when}`,
  running: "Läuft",
  restoredTo: (date) =>
    `Auf den Stand vom ${date} wiederhergestellt. Alle Geräte wurden abgemeldet. Personen und Passwörter sind auf dem Stand dieses Datums. Prüf sie.`,
  restoredFromBackup:
    "Aus einem Backup wiederhergestellt. Alle Geräte wurden abgemeldet. Personen und Passwörter sind auf dem Stand des Backups. Prüf sie.",
  dismiss: "Ausblenden",
};
