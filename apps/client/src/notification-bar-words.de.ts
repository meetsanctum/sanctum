import { number, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./notification-bar-words.en";

// What the notification bar says in German.

export const de: Words<typeof en> = {
  bar: "Benachrichtigungsleiste",
  somethingPlaying: "Es läuft etwas",
  rooms: (count) => `${count} Räume`,
  speakers: (count) => `${count} Lautsprecher`,
  players: (count) => `${count} Mediaplayer`,
  item: (title, where, state) =>
    [title, where, state].filter(Boolean).join(", "),
  several: (labels) =>
    `${labels.length} Dinge laufen gerade: ${labels.join("; ")}. Alle zeigen`,
  showPlayers: (label) => `${label}. Alle zeigen`,
  list: "Läuft gerade",
  playing: "Läuft",
  paused: "Pausiert",
  startingApps: "Apps werden gestartet",
  appsCount: (count, total) => `${count} von ${total}`,
  allRunning: "Alles läuft",
  updating: "Wird aktualisiert",
  updated: "Aktualisiert",
  didntWork: "Update hat nicht funktioniert",
  goingBack: "Wird zurückgenommen",
  machineStarted: "Läuft",
  machineRanFor: (minutes) =>
    minutes < 60
      ? `${number("de", minutes)} Min.`
      : `${Math.floor(minutes / 60)} Std.${minutes % 60 ? ` ${minutes % 60} Min.` : ""}`,
  machineFinished: "Fertig",
  machine: (name, running, value) =>
    [name, running ? "läuft" : "fertig", value].filter(Boolean).join(", "),
};
