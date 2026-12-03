import type { AppInfo, Language } from "@meetsanctum/app-sdk";
import type { PageParams } from "@meetsanctum/ui-sdk";

import { agentsTitle, canUseTitle } from "./agents/words";
import { deviceGroupTitle } from "./device-groups";
import { modelsTitle } from "./models/words";
import type { SetupTarget } from "./setup-guide";
import { settingsTitles } from "./settings-title-words";
import { sidebarWords } from "./sidebar-words";

// The system apps the shell brings, Settings and Automations, and the names
// and titles of Settings' pages: what the rest of the shell needs to open
// and name them, kept apart from their pages, which load the first time one
// opens (Home.tsx).

export const settingsApp = {
  id: "sanctum.settings",
  name: (language: Language) => settingsTitles[language].settings,
  icon: { glyph: "settings", color: "graphite" },
} as const;

export const automationsApp = {
  id: "sanctum.automations",
  name: (language: Language) => sidebarWords[language].automations,
  icon: { glyph: "sparkles", color: "blossom" },
} as const;

export const householdSettingsPage = "household";
export const peopleSettingsPage = "people";
/** Settings' page for one person, by their id. */
export const personSettingsPage = "person";
export const roomsSettingsPage = "rooms";
export const devicesSettingsPage = "devices";
/** Settings → Devices' page for one category, by its id. */
export const deviceGroupSettingsPage = "device-group";
export const maintenanceSettingsPage = "maintenance";
export const activitySettingsPage = "activity";
export const appsSettingsPage = "apps";
/** Settings' page for one app, by its id. */
export const appSettingsPage = "app";
export const agentsSettingsPage = "agents";
export const canUseSettingsPage = "ai-can-use";
export const modelsSettingsPage = "ai-models";
export const clientsSettingsPage = "clients";
export const systemSettingsPage = "system";

// An app's settings page's title, which Back on a page over it names too.
export function appSettingsTitle(language: Language, name: string) {
  return settingsTitles[language].app(name);
}

/** The page each step of the setup guide opens and starts. */
export const setupPage: Record<SetupTarget, string> = {
  "add-room": roomsSettingsPage,
  "add-devices": devicesSettingsPage,
  household: householdSettingsPage,
};

type Titles = (typeof settingsTitles)["en"];

// Settings' pages by their title's entry in Settings' words.
const pageTitles: Record<string, Exclude<keyof Titles, "app">> = {
  main: "settings",
  [householdSettingsPage]: "household",
  [peopleSettingsPage]: "people",
  [roomsSettingsPage]: "rooms",
  [devicesSettingsPage]: "devices",
  [maintenanceSettingsPage]: "maintenance",
  [activitySettingsPage]: "activity",
  [appsSettingsPage]: "apps",
  [clientsSettingsPage]: "linkedDevices",
  [systemSettingsPage]: "system",
};

// The AI pages, whose titles their own words hold.
const aiPageTitles: Record<string, string> = {
  [agentsSettingsPage]: agentsTitle,
  [canUseSettingsPage]: canUseTitle,
  [modelsSettingsPage]: modelsTitle,
};

/** A page of Settings' title, which Back on the page over it names. */
export function settingsPageTitle(
  language: Language,
  page: string,
  params: PageParams,
  apps: readonly AppInfo[],
) {
  const titles = settingsTitles[language];
  if (page === appSettingsPage) {
    const app = apps.find((each) => each.id === params.id);
    return app ? titles.app(app.name) : titles.settings;
  }
  if (page === deviceGroupSettingsPage) {
    return deviceGroupTitle(language, params.id) ?? titles.devices;
  }
  return aiPageTitles[page] ?? titles[pageTitles[page] ?? "settings"];
}
