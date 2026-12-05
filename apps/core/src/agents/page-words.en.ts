// Where people decide what AI agents may do, named as Settings and Apps name
// their pages, so an agent can tell a person where to look. An assistant
// gets them in the language of the request it acts on, as the person sees
// Settings; other agents get them in the home's, like every other name.

export const en = {
  settings: "Settings",
  devices: "Settings, Devices",
  canUse: "Settings, What AI Agents Can Use",
  apps: "Apps",
  // "Moods' settings", "Weather's settings".
  appSettings: (app: string) =>
    `${app}${app.endsWith("s") ? "'" : "'s"} settings`,
  keepingApp: "The app that keeps them",
};
