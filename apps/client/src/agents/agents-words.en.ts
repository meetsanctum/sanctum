import { productName } from "../brand";
import { en as titles } from "../settings-title-words.en";

// What Settings says of AI agents in English: the agents' list, renaming
// and removing one, adding one, and what AI agents can use, on its page and
// on an app's settings. The core's areas are permissions, titled by their
// own words; a line under each says what it covers.

export const en = {
  addAgent: "Add an agent",
  intro:
    "Let an AI program on a computer at home, such as Claude Code or Codex, use your home: turn on lights, run moods and answer questions. You choose what it can use.",
  // Who added an agent and when, before when it was last seen.
  addedBy: (person: string, when: string) => `Added by ${person} on ${when}`,
  /** Added on a shared device: "Added from Kitchen tablet on 20 Nov". */
  addedFrom: (device: string, when: string) =>
    `Added from ${device} on ${when}`,
  added: (when: string) => `Added on ${when}`,
  /** When it was added, for two agents of one name: "20 Nov at 10:15". */
  dayAt: (day: string, time: string) => `${day} at ${time}`,
  /** Under an assistant app's name: whose app it is. */
  assistantApp: `${productName} app`,
  // After an assistant app's name, in brackets, while it isn't working.
  appStates: { paused: "paused", off: "off", notRunning: "not running" },
  /** How many are on: "2 of 5 on". */
  onCount: (on: number, total: number) => `${on} of ${total} on`,
  remove: "Remove",
  renameTitle: "Rename this agent",
  removeTitle: (agent: string) => `Remove ${agent}?`,
  removeAbout:
    "It stops working at once, though a command it already sent may still finish. To use it again, add it again.",
  notRemoved: (agent: string) => `${agent} wasn't removed`,

  // Adding an agent.
  about:
    "An agent is an AI program on a computer at home, such as Claude Code or Codex.",
  namePlaceholder: "Codex on the office Mac",
  canUseList: "What AI agents can use",
  canUseDidntLoad: "What AI agents can use didn't load",
  closeAndOpen: "Close this and open it again.",
  loadingCanUse: "Loading what AI agents can use…",
  changeUnder: `Change any of these in ${titles.settings}, under ${titles.canUse}.`,
  on: "On",
  offUntil: "Off until you switch them on",
  continue: "Continue",
  /** What a setup's prompt says to the agent, with the command it runs. */
  prompt: (command: string) =>
    `Connect to my ${productName} home. Run \`${command}\` and do what it says.`,
  connect: (agent: string) => `Connect ${agent}`,
  promptAbout: `Copy this prompt and paste it into the agent on that computer. ${productName} shows here when it has connected.`,
  promptExpires: (minutes: number) =>
    `The prompt works once and expires ${minutes} minutes after you make it.`,
  byHand: "Set it up by hand",
  byHandAbout:
    "For an agent that can't run commands. Run this yourself in a terminal on that computer:",
  byHandExpires: (minutes: number) =>
    `It works once and expires ${minutes} minutes after you make it. It sets up the connector and shows the commands that add it to your agent, with nothing secret in them.`,
  copyPrompt: "Copy prompt",
  copyCommand: "Copy command",
  copied: "Copied",
  promptNotCopied: "The prompt wasn't copied",
  commandNotCopied: "The command wasn't copied",
  selected: "It's selected: copy it with your keyboard.",
  waiting: (agent: string) => `Waiting for ${agent} to connect`,
  connected: (agent: string) => `${agent} is connected`,
  /** Where and when it connected: an address and a time. */
  connectedFrom: (address: string, time: string) =>
    `It connected from ${address} at ${time}. It can use what's on in ${titles.canUse}.`,
  // A setup that ended before the agent connected.
  expired: "The prompt has run out",
  expiredAbout: (agent: string, minutes: number) =>
    `${agent} didn't connect within ${minutes} minutes. Make a new prompt and paste it in again.`,
  failed: "The prompt has stopped working",
  failedAbout: `Wrong codes were tried with it too often, so ${productName} stopped it. Make a new prompt and paste it in again.`,
  cancelled: "The prompt was cancelled",
  cancelledAbout: (agent: string) => `Make a new prompt to add ${agent}.`,
  makeNewPrompt: "Make a new prompt",
  couldntMakePrompt: "Couldn't make a new prompt",
  busy: "Several agents are being added already. Wait a few minutes, then try again.",

  // What AI agents can use.
  yourHome: "Your Home",
  forEveryAgent: "For every AI agent",
  whosHome: "What Tells Who's Home",
  asksFirst: "Asks before each turns on",
  inYourApps: "In Your Apps",
  alwaysOn: "Always on",
  actions: "Actions",
  information: "Information",
  changeInSettings: `Change it in ${titles.settings}`,
  toldWhatsOff:
    "AI agents are told what's switched off here, so they can say so.",
  /** An item's switch whose change the core may have made. */
  couldntConfirm: (item: string, on: boolean) =>
    `Couldn't confirm that “${item}” was turned ${on ? "on" : "off"}`,
  /** What an item needs that's off, by titles as one list. */
  needsOff: (titles: string, count: number) =>
    `Needs ${titles}, which ${count === 1 ? "is" : "are"} off for AI agents`,
  needsUnavailable: (titles: string, count: number) =>
    `Needs ${titles}, which ${count === 1 ? "is" : "are"} unavailable to AI agents`,
  /** What each of the core's areas covers, under its title. */
  areas: {
    places: "AI agents need them to do anything by room",
    lights: "Seeing them too",
    seeSwitches: "Plugs too",
    switches: "Plugs too, and what's plugged into them",
    media: "Play, pause, volume and mute, seeing them too",
    thermostats: "Heating, cooling and their temperatures, seeing them too",
    sensors: "Such as temperature and humidity",
    outside: "From Weather or a sensor, as chosen in Household settings",
    tellsWhosHome: "Tells who's home right now",
    activity: (peopleTitle: string) =>
      `The activity log, with names only if ${peopleTitle} is on`,
    history: "Up to 10 days back",
    announce: `In ${productName}'s voice, never on a muted speaker`,
    people: "Names, in the activity log too",
  },
  // The question before an area that tells who's home turns on: its title,
  // and why, before mayShare.
  turnOn: {
    motion: {
      title: "Let AI agents know when there's motion?",
      why: "Motion can show when someone is home.",
    },
    contact: {
      title:
        "Let AI agents know whether your doors, windows and contact sensors are open?",
      why: "A door opening can show when someone is home.",
    },
    button: {
      title: "Let AI agents see your remotes' presses?",
      why: "A remote's press can show when someone is home.",
    },
    power: {
      title: "Let AI agents see how much power your devices use?",
      why: "A TV or a kettle drawing power can show when someone is home.",
    },
    activity: {
      title: "Let AI agents see what happened at home?",
      why: "What happened at home can show when someone was there.",
    },
    history: {
      title: "Let AI agents see what your devices reported?",
      why: "What your devices reported can show when someone was home.",
    },
    people: {
      title: "Let AI agents see who lives here?",
      why: "It gives AI agents the names of the people who live here.",
    },
  },
  mayShare:
    "AI agents may share what they read with the company that runs them.",
};
