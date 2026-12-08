import { number, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./tile-words.en";

// What the home's device tiles say under their names in German, and what
// groups them.

const percent = (value: number) =>
  number("de", value, { style: "unit", unit: "percent" });

export const de: Words<typeof en> = {
  on: "Ein",
  off: "Aus",
  unknown: "Unbekannt",
  notResponding: "Reagiert nicht",
  heldColour: "Aus · neue Farbe beim Einschalten",
  heldLevel: (level) => `Aus · ${percent(level)} beim Einschalten`,
  level: (level) => percent(level),
  running: (minutes) =>
    minutes < 1
      ? "Läuft"
      : minutes < 60
        ? `Läuft · ${number("de", minutes)} Min.`
        : `Läuft · ${Math.floor(minutes / 60)} Std.${minutes % 60 ? ` ${minutes % 60} Min.` : ""}`,
  finished: "Fertig",
  notRunning: "Läuft nicht",
  offline: "Offline",
  notPaired: "Nicht gekoppelt",
  idle: "Bereit",
  quiet: "Meldet sich nicht",
  waitingForReading: "Wartet auf einen Messwert",
  sensorError: "Sensorfehler",
  measures: {
    temperature: "Temperatur",
    humidity: "Luftfeuchtigkeit",
    illuminance: "Helligkeit",
  },
  humidity: (low, high) =>
    low === high
      ? percent(low)
      : `${number("de", low)}\u00a0–\u00a0${percent(high)}`,
  spokenRange: (low, high) => `${low} bis ${high}`,
  noRoom: "Kein Raum",
  unknownDevices: "Unbekannte Geräte",
  onCount: (count) => `${count} an`,
  switchTypes: { plug: "Steckdosen", switch: "Schalter" },
};
