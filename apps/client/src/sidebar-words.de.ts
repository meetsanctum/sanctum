import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./sidebar-words.en";

// What the sidebar says in German.

export const de: Words<typeof en> = {
  keepShown: "Seitenleiste eingeblendet lassen",
  hide: "Seitenleiste ausblenden",
  navigation: "Angeheftete Apps, Dashboards, Kategorien und Räume",
  dashboards: "Dashboards",
  categories: "Kategorien",
  rooms: "Räume",
  otherRooms: "Weitere Räume",
  pinnedApps: "Angeheftete Apps",
  pinApps: "Apps anheften",
  apps: "Apps",
  automations: "Automationen",
};
