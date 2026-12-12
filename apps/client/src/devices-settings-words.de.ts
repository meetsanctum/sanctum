import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./devices-settings-words.en";

// What Settings → Devices says in German.

export const de: Words<typeof en> = {
  devices: "Geräte",
  addDevices: "Geräte hinzufügen",
  unknownDevices: "Unbekannte Geräte",
  noDevices: "Noch keine Geräte.",
  noneLeft: {
    lights: {
      title: "Keine Lichter mehr",
      detail: "Lichter, die du hinzufügst, erscheinen hier",
    },
    switches: {
      title: "Keine Schalter mehr",
      detail: "Schalter, die du hinzufügst, erscheinen hier",
    },
    environment: {
      title: "Keine Sensoren mehr",
      detail: "Sensoren, die du hinzufügst, erscheinen hier",
    },
    security: {
      title: "Keine Sicherheitsgeräte mehr",
      detail:
        "Kontakt- und Bewegungssensoren, die du hinzufügst, erscheinen hier",
    },
    media: {
      title: "Keine Mediaplayer mehr",
      detail: "Mediaplayer, die du hinzufügst, erscheinen hier",
    },
    buttons: {
      title: "Keine Taster mehr",
      detail: "Taster, die du hinzufügst, erscheinen hier",
    },
    unknown: {
      title: "Keine unbekannten Geräte mehr",
      detail: "Unbekannte Geräte, die du hinzufügst, erscheinen hier",
    },
  },

  needAttention: (count) =>
    plural("de", count, {
      one: "# braucht Aufmerksamkeit",
      other: "# brauchen Aufmerksamkeit",
    }),
  updates: (count) =>
    plural("de", count, { one: "# Update", other: "# Updates" }),
  found: (count) => `${number("de", count)} gefunden`,
  deviceCount: (count) =>
    plural("de", count, { one: "# Gerät", other: "# Geräte" }),

  updated: (name) => `${name} ist aktualisiert.`,
  updateUnfinished: (name) =>
    `Das Update von ${name} wurde nicht abgeschlossen.`,

  foundOnNetwork: "In deinem Netzwerk gefunden",
  add: "Hinzufügen",
  addFound: (name) => `${name} hinzufügen`,
  addFoundDescribed: (name, description) =>
    `${name} (${description}) hinzufügen`,
  notSupported: "Nicht unterstützt",
};
