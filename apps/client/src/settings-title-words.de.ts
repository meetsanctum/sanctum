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
  withoutApp: "Geräte ohne App",
  system: "System",
  agents: "KI-Agenten",
  canUse: "Was KI-Agenten nutzen dürfen",
  models: "KI-Modelle",
  app: (name) => `Einstellungen für ${name}`,
};
