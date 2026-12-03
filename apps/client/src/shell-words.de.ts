import type { Words } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import { de as titles } from "./settings-title-words.de";
import type { en } from "./shell-words.en";

// What the shell around pages says in German.

export const de: Words<typeof en> = {
  done: "Fertig",
  close: "Schließen",
  cancel: "Abbrechen",
  save: "Sichern",
  back: "Zurück",
  tryAgain: "Erneut versuchen",
  backTo: (page) => `Zurück zu „${page}“`,
  sidebar: "Seitenleiste",
  hideSidebar: "Seitenleiste ausblenden",
  showSidebar: "Seitenleiste einblenden",
  settings: titles.settings,
  edit: (dashboard) => `${dashboard} bearbeiten`,
  more: (dashboard) => `${dashboard}: mehr`,
  rename: "Umbenennen",
  renameDashboard: "Dieses Dashboard umbenennen",
  nameShows: "Der Name erscheint auf jedem Gerät im Zuhause.",
  name: "Name",
  notRenamed: (dashboard) => `${dashboard} wurde nicht umbenannt`,
  menuOf: (person) => `Menü von ${person}`,
  profile: "Profil",
  signOut: "Abmelden",
  removed: "Dieses Gerät wurde entfernt.",
  mismatch: {
    needsSanctum: `Diese Seite braucht ein neueres ${productName}`,
    updateSanctum: (app) =>
      `Aktualisiere ${productName}, um sie zu öffnen. Was ${app} zum Zuhause beiträgt, funktioniert weiter.`,
    needsPages: (app) => `Diese Seite braucht ein Update von ${app}`,
    madeForOlder: (app) =>
      `Sie wurde für ein älteres ${productName} gemacht. Was ${app} zum Zuhause beiträgt, funktioniert weiter.`,
    needsClient: "Aktualisiere diese App, um die Seite zu öffnen",
    tooOld: (app, version) =>
      `Sie ist zu alt für die Seiten von ${app} ${version}. Was ${app} zum Zuhause beiträgt, funktioniert weiter.`,
  },
};
