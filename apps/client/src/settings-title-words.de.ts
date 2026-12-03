import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./settings-title-words.en";

// Settings' pages' titles in German.

export const de: Words<typeof en> = {
  settings: "Einstellungen",
  household: "Haushalt",
  people: "Personen",
  rooms: "Räume und Etagen",
  devices: "Geräte",
  maintenance: "Wartung",
  activity: "Aktivität",
  apps: "Apps",
  linkedDevices: "Verknüpfte Geräte",
  system: "System",
  app: (name) => `Einstellungen für ${name}`,
};
