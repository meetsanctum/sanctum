import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./page-words.en.js";

// The pages in German, as the client's German titles name them.

export const de: Words<typeof en> = {
  settings: "Einstellungen",
  devices: "Einstellungen, Geräte",
  canUse: "Einstellungen, Was KI-Agenten nutzen dürfen",
  apps: "Apps",
  appSettings: (app) => `Einstellungen für ${app}`,
  keepingApp: "Die App, in der sie sind",
};
