import { number, plural } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import { en as devicePage } from "./device-page-words.en";
import { en as devicesSettings } from "./devices-settings-words.en";
import { en as placesSettings } from "./places-settings-words.en";
import { en as repair } from "./repair-words.en";

// What adding devices says in English: Add devices' pages and cards, the
// dialog that adds a device found from Settings → Devices, what adding and
// repairing say once an attempt ends, the guide that sets a home up, and the
// offer of a Zigbee stick's app. A name in them is a device's, a room's, a
// category's, a person's or an app's.

const minutes = (seconds: number) =>
  plural("en", Math.round(seconds / 60), {
    one: "# minute",
    other: "# minutes",
  });

const running = (apps: string, count: number) =>
  `${apps} ${count === 1 ? "is" : "are"} running`;

export const en = {
  addDevices: devicesSettings.addDevices,
  devicesFound: "Devices found",
  /** How many found can be added: "2 found". */
  found: devicesSettings.found,
  noneFound: "None found",
  add: devicesSettings.add,
  adding: "Adding…",
  /** Add with what it adds: "Add Hue bulb", "Add ESPHome". */
  addNamed: devicesSettings.addFound,
  added: "Added",
  checking: repair.checking,
  asking: repair.asking,
  continue: repair.continue,
  stopping: "Stopping…",
  notSupported: devicesSettings.notSupported,
  tryInAMoment: "Try again in a moment.",

  // The first page.
  whatAreYouAdding: "What are you adding?",
  appsDidntLoad: "This home's apps didn't load",
  openAppsToSee: "Open Apps to see which are running.",
  openApps: "Open Apps",
  notSetUp: "Not set up",
  onYourWifi: "Already on your Wi‑Fi",
  lightsSensorsRemotes: "Lights, sensors and remotes",
  start: "Start",
  /** A radio whose app's name isn't known. */
  newDevices: "New devices",
  noAdders: "No app in this home adds devices yet",
  addAnAdder: "Add one in Apps, such as Zigbee or ESPHome.",
  nothingCanAdd: "Nothing can add devices right now",
  noAdderRunning: "No app that adds devices is running",
  // Each app that adds devices and isn't running, by its name.
  isOff: (app: string) => `${app} is off.`,
  isPaused: (app: string) => `${app} is paused.`,
  /** With why it gave up: "Zigbee stopped after 5 failures in 10 minutes." */
  gaveUp: (app: string, why: string) => `${app} ${why}.`,
  stoppedUntilRestart: (app: string) =>
    `${app} isn't running. It starts again when ${productName} restarts.`,
  /** Names those it means where only some need starting, else "it" or "them". */
  turnOnInApps: (names: string | null, count: number) =>
    names
      ? `Turn ${names} on in Apps.`
      : count === 1
        ? "Turn it on in Apps."
        : "Turn them on in Apps.",
  startAgainInApps: (names: string | null, count: number) =>
    names
      ? `Start ${names} again in Apps.`
      : count === 1
        ? "Start it again in Apps."
        : "Start them again in Apps.",
  showsOnceRunning: (count: number) =>
    count === 1
      ? "It shows here once it's running."
      : "They show here once they're running.",
  // What the dimmed ways wait for, the apps listed: "Zigbee and ESPHome".
  radiosGettingReady: "Waiting for radios to be ready.",
  backOnceRunning: (apps: string, count: number, afterUpdate: boolean) =>
    `${afterUpdate ? "Apps are restarting after the update. " : ""}These are back once ${running(apps, count)}.`,
  foundOnceRunning: (apps: string, count: number) =>
    `Found devices show once ${running(apps, count)}.`,
  dimmedOnceRunning: (apps: string, count: number) =>
    `The dimmed choices are back once ${running(apps, count)}.`,

  // A radio's page.
  gettingReady: "Getting ready…",
  /** After the time left, for a screen reader: "3:52 left." */
  left: " left. ",
  lookingNow: "Looking for devices…",
  /** What is going on, for a screen reader. */
  looking: "Looking for devices",
  stoppedLooking: "Stopped looking",
  timesUp: "Time's up",
  couldntStartLooking: "Couldn't start looking",
  stopLooking: "Stop looking",
  startAgain: "Start again",
  devicesThatJoined: "Devices that joined",
  /** By the radio's app's name, if known, and how long it lets them join. */
  canJoin: (app: string | null, seconds: number) =>
    `${app ? `${app} devices` : "New devices"} can join for ${minutes(seconds)}. When the time is up, you can start again.`,
  cantJoin: (app: string | null, seconds: number) =>
    `${app ? `${app} devices` : "New devices"} can't join right now. Start again to give them another ${minutes(seconds)}.`,
  // Why looking couldn't start, or stop.
  cantJoinNow: (app: string | null) =>
    `${app ?? "Its app"} isn't running, so its devices can't join now.`,
  couldntLetJoin: `${productName} couldn't let devices join. Try again in a moment.`,
  lookingDidntStop: "Looking didn't stop",
  stillJoining: "Devices can still join until the time is up.",
  closeAnyway: "Close anyway",
  // What drivers found.
  nothingFoundYet:
    "Nothing found yet. Check your device is switched on and connected to your Wi‑Fi.",
  dontSeeYours:
    "Don't see yours? Check it's switched on and connected to your Wi‑Fi.",

  // A device's card.
  stage: {
    joining: "Joining…",
    settingUp: "Setting up…",
    ready: "Ready",
    joinedAgain: "Joined again",
    cantUse: `${productName} can't use this device`,
    failed: "Device failed to join",
  },
  cantUseKeep: `${productName} can't use this device. Keep it in a room, or remove it.`,
  resetAndStartAgain: "Reset it, then start again.",
  newDevice: "New device",
  /** Its name's field, for a screen reader, by what its app calls it. */
  nameFor: (type: string) => `Name for ${type}`,
  blink: "Blink",
  blinking: "Blinking…",
  blinkNamed: (name: string) => `Blink ${name}`,
  didntBlink: (name: string) => `${name} didn't blink`,
  remove: devicePage.menu.remove,
  removeNamed: (name: string) => `Remove ${name}`,
  showAs: devicePage.menu.showAs,
  /** Its choices, for a screen reader: "Desk: show as". */
  showAsOf: (name: string) => `${name}: show as`,
  /** Its menu button, for a screen reader: "Desk: show as, Door". */
  showAsChosen: (name: string, shownAs: string) =>
    `${name}: show as, ${shownAs}`,
  room: devicePage.menu.room,
  newRoom: "New room",
  addRoom: placesSettings.addRoom,
  /** A device or a room by its name. */
  couldntAdd: placesSettings.addFailed,
  couldntStopAdding: (name: string) => `Couldn't stop adding ${name}`,
  notSaved: (name: string) => `${name}'s changes weren't saved`,

  // The dialog that adds a device found, from Settings → Devices.
  addedTo: (category: string) => `Added to ${category}`,
  nameAndPlace: "Name it and choose its room.",
  takesSeconds: "This takes a few seconds.",
  appStopped: (app: string) => `${app} stopped.`,
  appRestarted: (app: string) => `${app} restarted.`,
  addAgain: "Add again",
  openApp: (app: string) => `Open ${app}`,
  /** How far it has come, for a screen reader: "Step 2 of 3". */
  step: (step: number, of: number) => `Step ${step} of ${of}`,

  // Why adding didn't go through, by its app's name, if known.
  cantAddNow: (app: string | null) =>
    `${app ?? "Its app"} isn't running, so it can't add it now.`,
  noTimelyAnswer: repair.noTimelyAnswer,
  goneFromNetwork: "It's no longer on your network.",
  appFailed: repair.appFailed,
  /** How an attempt to add or repair a device ended, where someone didn't cancel it. */
  ended: {
    adding: {
      time: "Adding stopped after 3 minutes. Add it again when you're ready.",
      replaced: "Adding was started again on another screen.",
      wrong: "Too many wrong answers. Add it again when you're ready.",
      stopped: (app: string | null) =>
        `${app ?? "Its app"} stopped, so adding stopped. Add it again.`,
    },
    repairing: {
      time: "Repairing stopped after 3 minutes. Try again when you're ready.",
      replaced: "Repairing was started again on another screen.",
      wrong: "Too many wrong answers. Try again when you're ready.",
      stopped: (app: string | null) =>
        `${app ?? "Its app"} stopped, so repairing stopped. Try again.`,
    },
    removed: "It was removed.",
    settled: repair.notNeeded,
  },
  // A code that lasts only a while, for a screen reader.
  timeUp: repair.timeUp,
  tenSecondsLeft: "10 seconds remaining.",

  // Setting the home up, on the dashboard.
  setup: {
    welcome: "Welcome",
    welcomeNamed: (person: string) => `Welcome, ${person}`,
    title: "Set up your home",
    intro: (steps: number) =>
      `${["No", "One", "Two", "Three"][steps] ?? steps} steps, in any order. Lights, switches and remotes then show here, room by room.`,
    finish: "Finish setting up",
    /** After a step's title, for a screen reader. */
    done: ", done",
    location: "Set where the home is",
    locationWhy: "For the weather, and lights that follow daylight",
    setLocation: "Set location",
    change: "Change",
    changeLocation: "Change where the home is",
    /** Where it is, its degrees written: "46.95° N, 7.45° E". */
    coordinates: (
      latitude: string,
      isNorth: boolean,
      longitude: string,
      isEast: boolean,
    ) =>
      `${latitude} ${isNorth ? "N" : "S"}, ${longitude} ${isEast ? "E" : "W"}`,
    rooms: "Add your rooms",
    roomsWhy: "So each device is named after the room it’s in",
    addMore: "Add more",
    addRooms: "Add rooms",
    addMoreRooms: "Add more rooms",
    /** After the first three rooms' names: "Kitchen, Office, Hall and 2 more". */
    more: (count: number) => `${count} more`,
    devices: "Add lights, switches and remotes",
    devicesHow: "Set each to pairing mode, as its instructions say",
  },

  /** Over the Zigbee app's add sheet, once a stick is plugged in. */
  sticksPluggedIn: (count: number) =>
    count > 1
      ? "Zigbee sticks were plugged in"
      : "A Zigbee stick was plugged in",
  // An app offered once devices it finds announce themselves, by its name.
  offer: {
    /** On its card: "2 ESPHome devices found". */
    found: (app: string, found: number) =>
      `${number("en", found)} ${app} ${plural("en", found, { one: "device found", other: "devices found" })}`,
    /** Above its add sheet's title: "2 ESPHome devices were found". */
    lead: (app: string, found: number) =>
      found === 1
        ? `${/^[AEIOU]/i.test(app) ? "An" : "A"} ${app} device was found`
        : `${number("en", found)} ${app} devices were found`,
    detailsDidntLoad: (app: string) => `${app}'s details didn't load`,
  },
};
