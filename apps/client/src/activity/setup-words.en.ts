import { number } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";

// What the activity log says in English of what the household sets up:
// places, dashboards, automations, people and their sign-ins, invites,
// shared devices, apps and the home; of AI agents and AI models; and of
// Sanctum itself: its starts, restarts, updates and services, and the apps'
// versions it changes. A name in them is a room's, a person's, an app's, a
// device's or an AI model's, as the household has it.

// Something people set up, by what it is and its name: "Added the room
// Office".
const thing = (noun: string) => ({
  add: (name?: string) => `Added ${noun}${name ? ` ${name}` : ""}`,
  update: (name?: string) => `Changed ${noun}${name ? ` ${name}` : ""}`,
  remove: (name?: string) => `Removed ${noun}${name ? ` ${name}` : ""}`,
});

// A person's, or anyone's: "Alex's invite", "an invite".
const whose = (name: string | undefined, someone: string) =>
  name ? `${name}'s` : someone;

export const en = {
  room: thing("the room"),
  floor: thing("the floor"),
  zone: thing("the zone"),
  workflow: thing("the automation"),
  dashboard: thing("the dashboard"),
  person: {
    add: (name?: string) => `Added ${name ?? "someone"}`,
    update: (name?: string) => `Changed ${name ?? "someone"}`,
    remove: (name?: string) => `Removed ${name ?? "someone"}`,
  },
  rearranged: (dashboard?: string) => `Rearranged ${dashboard ?? "Home"}`,
  appSettings: "Changed app settings",
  appSettingsFailed: "Couldn't change app settings",
  // An app, by the name the entry kept once it's gone.
  deletedData: (app?: string) => `Deleted ${app ?? "an app"}'s data`,
  couldntDeleteData: (app?: string) =>
    `Couldn't delete ${app ?? "an app"}'s data`,
  addedApp: (app?: string) => `Added ${app ?? "an app"}`,
  couldntAddApp: (app?: string) => `Couldn't add ${app ?? "an app"}`,
  removedApp: (app?: string) => `Removed ${app ?? "an app"}`,
  couldntRemoveApp: (app?: string) => `Couldn't remove ${app ?? "an app"}`,
  /** On an app's own page, where the app goes without saying. */
  app: {
    turnedOff: "Turned the app off",
    couldntTurnOff: "Couldn't turn the app off",
    turnedOn: "Turned the app on",
    couldntTurnOn: "Couldn't turn the app on",
    restarted: "Restarted the app",
    couldntRestart: "Couldn't restart the app",
    wentBack: "Went back to the app's version before",
    couldntGoBack: "Couldn't go back to the app's version before",
    allowed: "Allowed the app's new version",
    couldntAllow: "Couldn't allow the app's new version",
  },
  homeDetails: "Changed the home's details",
  homeLanguage: {
    en: "Set the home's language to English",
    de: "Set the home's language to German",
  },
  lookedUpHome: "Looked up where the home is",
  outside: {
    chose: "Chose where the outside temperature comes from",
    keptWeather: "Kept Weather's outside temperature history",
    forgotWeather: "Stopped keeping Weather's outside temperature history",
  },
  setSignIn: (name?: string) => `Set ${whose(name, "a")} sign-in`,
  removedSignIn: (name?: string) => `Removed ${whose(name, "a")} sign-in`,
  changedPassword: (name?: string) => `Changed ${whose(name, "a")} password`,
  /** On a device signed in as them, without the old password. */
  choseNewPassword: "Chose a new password without the old one",
  madeRecoveryCode: "Made a recovery code",
  madeResetCode: (name?: string) =>
    `Made ${name ?? "someone"} a code for a new password`,
  invited: (name?: string) => `Invited ${name ?? "someone"} to sign in`,
  cancelledInvite: (name?: string) => `Cancelled ${whose(name, "an")} invite`,
  choseWithRecoveryCode: "Chose a new password with a recovery code",
  choseWithCode: "Chose a new password with a code",
  joinedWithInvite: "Joined with an invite code",
  /** A right code from a device that wasn't connected directly. */
  inviteNotDirect: `A device using an invite code wasn't connected to ${productName} directly`,
  inviteTriedTooOften: (name?: string) =>
    `${whose(name, "An")} invite code was tried too often`,
  inviteDidntCheck: "An invite code didn't check",
  signedIn: "Signed in",
  signInDidntWork: "A sign-in didn't work",
  setUp: `Set up ${productName}`,
  pairAsked: "A shared device asked to join",
  pairApproved: "Let a shared device join",
  pairNotDirect: `A shared device wasn't connected to ${productName} directly`,
  pairCouldntCheck: "Couldn't check a shared device",
  paired: (name?: string) => `Paired ${name ?? "a device"}`,
  renamedAgent: (name: string) => `Renamed an AI agent to ${name}`,
  renamedDevice: (name?: string) =>
    name ? `Renamed a device ${name}` : "Renamed a device",
  removedAgent: (name?: string) => `Removed ${name ?? "an AI agent"}`,
  signedOut: (name?: string) => `Signed out ${name ?? "a device"}`,
  letDevicesJoin: "Let devices join",
  stoppedDevicesJoining: "Stopped letting devices join",
  allowedWithoutApp: "Allowed devices without the app",
  couldntAllowWithoutApp: "Couldn't allow devices without the app",
  stoppedAllowingWithoutApp: "Stopped allowing devices without the app",
  couldntStopAllowingWithoutApp:
    "Couldn't stop allowing devices without the app",
  turnedOnHomeAssistant: "Turned on Connect as Home Assistant",
  couldntTurnOnHomeAssistant: "Couldn't turn on Connect as Home Assistant",
  turnedOffHomeAssistant: "Turned off Connect as Home Assistant",
  couldntTurnOffHomeAssistant: "Couldn't turn off Connect as Home Assistant",

  // Adding an AI agent, and what AI agents can use.
  agents: {
    startedAdding: (name?: string) => `Started adding ${name ?? "an AI agent"}`,
    stoppedAdding: "Stopped adding an AI agent",
    added: (name?: string) => `Added ${name ?? "an AI agent"}`,
    triedCodes: "Held back a computer trying codes for adding an AI agent",
    wrongCode: "Someone tried a wrong code for adding an AI agent",
    /** An app's offer, or one of the home's areas, by its title. */
    letUse: (title: string) => `Let AI agents use “${title}”`,
    stoppedUsing: (title: string) => `Stopped AI agents using “${title}”`,
    /** Titles in quotes, as notAllowed lists them. */
    quoted: (title: string) => `“${title}”`,
    /** What an AI agent called while what it needs is off. */
    notAllowed: (titles: string) => `Not allowed: ${titles}`,
    notAllowedApps: "Not allowed to read what apps bring",
    atOnce: "Held back for asking too much at once",
    commands: "Held back for changing devices too often",
    tooOften: "Held back for asking too often",
  },
  // The home's AI models, by their source: "Qwen3 8B on Office Mac".
  models: {
    aModel: "a model",
    on: (model: string, computer: string) => `${model} on ${computer}`,
    /** A computer's source that has neither its name nor its address. */
    onAComputer: (model: string) => `${model} on a computer`,
    onSanctum: (model: string) => `${model} on ${productName}`,
    with: (model: string, provider: string) => `${model} with ${provider}`,
    several: "multiple AI models",
    added: (source: string) => `Added ${source} to AI models`,
    chose: (source: string) => `Chose ${source} as the AI model in use`,
    replacedKey: (source: string) => `Replaced the key for ${source}`,
    changed: (source: string) => `Changed ${source}`,
    removed: (source: string) => `Removed ${source} from AI models`,
    // An app's turn with the AI model, never what was said.
    noneInUse: (app: string) =>
      `${app} asked the AI model, but none was in use`,
    severalDidntAnswer: (app: string) => `The AI models didn't answer ${app}`,
    didntAnswer: (source: string, app: string) =>
      `${source} didn't answer ${app}`,
    /** "Moods asked Qwen3 8B on Office Mac: 1,204 tokens in 2.3 s". */
    asked: (app: string, source: string, tokens: number, seconds: number) =>
      `${app} asked ${source}: ${number("en", tokens)} tokens in ${seconds.toFixed(1)} s`,
  },

  // Sanctum itself.
  system: {
    aService: "A service",
    updated: (version: string) => `Updated to ${version}`,
    upToDate: "Already up to date",
    updateDidntWork: (version: string) =>
      `The update to ${version} didn't work`,
    /** After an update that didn't work, back on the version it had. */
    wentBack: (version?: string) =>
      `${productName} went back to ${version ?? "the version before"}, as it was. Try again once a newer version is out.`,
    nothingChanged: "Nothing changed.",
    // Why a service couldn't start.
    noAdapter:
      "No Zigbee adapter is plugged in. Plug it in, and Zigbee starts by itself.",
    adapterGone:
      "The Zigbee adapter it uses isn't plugged in. Plug it in again, and Zigbee starts by itself.",
    severalAdapters:
      "Several Zigbee adapters are plugged in. Open Zigbee and choose one under Zigbee adapter.",
    chooseAdapterType: `${productName} doesn't recognise this Zigbee adapter's type by itself. Open Zigbee and choose the adapter type under Zigbee adapter.`,
    /** What it waits for memory for, as a sentence. */
    memory: (wait: string) => `${wait}.`,
    triesAgain: "It will try again by itself.",
    // An app's version, which Sanctum changes.
    updatedApp: (app: string, version: string) =>
      `Updated ${app} to ${version}`,
    didntStart: (app: string, version: string) =>
      `${app} ${version} didn't start`,
    itWentBack: (version: string) => `It went back to ${version}`,
    appWentBack: (app: string, version: string) =>
      `${app} went back to ${version}`,
    couldntGoBack: (app: string, version: string) =>
      `${app} couldn't go back to ${version}`,
    stayedOn: (version: string) => `It stayed on ${version}`,
    started: `${productName} started`,
    /** "It was off from 03:12, for 4 min". */
    wasOff: (from: string, duration: string) =>
      `It was off from ${from}, for ${duration}`,
    stoppedUnexpectedly: "It had stopped unexpectedly",
    version: (version: string) => `Version ${version}`,
    updateStarted: "Update started",
    updateCouldntStart: "Update couldn't start",
    restarted: `Restarted ${productName}`,
    couldntRestart: `Couldn't restart ${productName}`,
    shutDown: `Shut ${productName} down`,
    couldntShutDown: `Couldn't shut ${productName} down`,
    couldntFreeSpace: "Couldn't free up space",
    /** "Freed 1.2 GB". */
    freed: (size: string) => `Freed ${size}`,
    freedSpace: "Freed up space",
    restored: "Restored a backup",
    restoredWhy:
      "Everyone was signed out, and signs in again as the backup had it",
    restoreNoticeAway: "Put the restore notice away",
    serviceStarted: (service: string) => `${service} started`,
    serviceStartedAgain: (service: string) => `${service} started again`,
    hadStopped: `It had stopped · ${productName}`,
    serviceStopped: (service: string) => `${service} stopped`,
    noAppNeedsIt: "No app needs it now",
    serviceFailed: (service: string) => `${service} stopped unexpectedly`,
    startsAgain: "It will start again by itself",
    serviceCouldntStart: (service: string) => `${service} couldn't start`,
    zigbeeAdapter: "Zigbee uses the adapter plugged in",
    chosenByHand: "Chosen by hand",
  },
};
