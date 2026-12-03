import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./maintenance-words.en";

// What Maintenance says in German.

const percent = (value: number) =>
  number("de", value, { style: "unit", unit: "percent" });
const devices = (count: number) =>
  plural("de", count, { one: "# Gerät", other: "# Geräte" });

export const de: Words<typeof en> = {
  title: "Wartung",
  percent,
  yesterday: "gestern",
  sinceDate: (date) => `dem ${date}`,
  quiet: (since) =>
    `Seit ${since} nicht mehr gemeldet: Probier eine neue Batterie`,
  lowBattery: "Batterie schwach: bald ersetzen",
  lowBatteryAt: (charge) =>
    `Batterie schwach, ${percent(charge)}: bald ersetzen`,
  batteries: (count) =>
    plural("de", count, { one: "# Batterie", other: "# Batterien" }),
  updates: (count) =>
    plural("de", count, { one: "# Update", other: "# Updates" }),
  tile: {
    quiet: (name, since) => `${name} hat sich seit ${since} nicht gemeldet`,
    low: (name) => `Die Batterie von ${name} ist schwach`,
    lowAt: (name, charge) =>
      `Die Batterie von ${name} steht bei ${percent(charge)}`,
    goneQuiet: "Verstummt",
    batteryLow: "Batterie schwach",
    batteryAt: (charge) => `Batterie ${percent(charge)}`,
    quietLabel: (name, since) =>
      `${name} hat sich seit ${since} nicht gemeldet. Die Batterie ist vielleicht leer. Öffnet Wartung`,
    lowLabel: (name) => `Die Batterie von ${name} ist schwach. Öffnet Wartung`,
    lowAtLabel: (name, charge) =>
      `Die Batterie von ${name} ist schwach, ${percent(charge)}. Öffnet Wartung`,
    batteries: "Batterien",
    replace: (count) => `${count} ersetzen`,
    severalLabel: (count, said) =>
      `Batterien, ${count} ersetzen: ${said}. Öffnet Wartung`,
  },

  batteriesTitle: "Batterien",
  batteriesHint: (count) => `${devices(count)} · niedrigste zuerst`,
  noRoom: "Kein Raum",
  newBattery: (before) => `Neue Batterie, vorher ${percent(before)}`,
  noLongerLow: "Batterie nicht mehr schwach",
  notLow: "Batterie nicht schwach",
  ago: (minutes) =>
    minutes < 1
      ? "gerade eben"
      : minutes < 60
        ? `vor ${plural("de", minutes, { one: "# Minute", other: "# Minuten" })}`
        : `vor ${plural("de", Math.floor(minutes / 60), { one: "# Stunde", other: "# Stunden" })}`,
  heardFrom: (ago) => `Zuletzt gemeldet: ${ago}`,
  chargeWithReading: "Meldet die Ladung mit der nächsten Messung",
  chargeWhenPressed: "Meldet die Ladung beim nächsten Drücken",
  chargeWhenReports: "Meldet die Ladung, sobald es sich wieder meldet",
  chargeNotKnown: "Ladung noch nicht bekannt",
  lastAt: (charge) => `Zuletzt ${percent(charge)}`,
  low: "Schwach",
  noBatteries: "Noch keine Geräte mit Batterie",
  noBatteriesDetail:
    "Fernbedienungen und Sensoren zeigen hier ihre Ladung, sobald sie verbunden sind",

  updatesTitle: "Updates",
  upToDate: "Aktuell",
  upToDateChecked: (ago) => `Aktuell, ${ago} geprüft`,
  devicesUpToDate: (count) => `${devices(count)} aktuell`,
  devicesUpToDateChecked: (count, ago) =>
    `${devices(count)} aktuell, ${ago} geprüft`,
  checking: "Wird gesucht …",
  checkForUpdates: "Nach Updates suchen",
  notChecked: "Noch nicht geprüft",
  notCheckedDetail:
    "Such nach Updates, um zu sehen, ob neue Firmware angeboten wird",
  allUpToDate: "Alles ist aktuell",
  allUpToDateDetail:
    "Neue Firmware erscheint hier, sobald der Hersteller eines Geräts sie anbietet",
  more: (name) => `${name}: Mehr`,
  firmware: (version) => `Firmware ${version}`,
  cancelUpdate: "Update abbrechen",
  stopUpdate: "Update stoppen",
  checked: "Nach Updates gesucht.",
  stopped: (name) => `Das Update von ${name} ist gestoppt.`,
  onItsWay: (name) => `Das Update von ${name} ist unterwegs.`,
};
