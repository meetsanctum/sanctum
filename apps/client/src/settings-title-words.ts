import type { Words } from "@meetsanctum/app-sdk/words";

// The shell names Settings' pages before their contents load.
const en = {
  settings: "Settings",
  household: "Household",
  people: "People",
  rooms: "Rooms and Floors",
  devices: "Devices",
  maintenance: "Maintenance",
  activity: "Activity",
  apps: "Apps",
  linkedDevices: "Linked Devices",
  system: "System",
  app: (name: string) => `${name} Settings`,
};

const de: Words<typeof en> = {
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

export const settingsTitles = { en, de };
