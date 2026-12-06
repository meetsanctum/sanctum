// Settings' pages' titles in English, which the shell names before their
// contents load. Settings' titles are in Title Case.

export const en = {
  settings: "Settings",
  household: "Household",
  people: "People",
  rooms: "Rooms and Floors",
  devices: "Devices",
  maintenance: "Maintenance",
  activity: "Activity",
  apps: "Apps",
  linkedDevices: "Linked Devices",
  /** Under Linked Devices; in sentence case, as its row there says it. */
  withoutApp: "Devices without the app",
  system: "System",
  agents: "AI Agents",
  canUse: "What AI Agents Can Use",
  models: "AI Models",
  app: (name: string) => `${name} Settings`,
};
