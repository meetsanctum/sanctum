import { number, plural } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";

// What a device's pages say in English: its detail's header and pages, its
// Settings page, renaming and removing it, its line, choosing
// its room, an app's page in its detail, and why something done to it
// didn't go through. A name in them is a device's, a room's, a dashboard's
// or an app's, as the household or the app has it.

// An app's name as its own: "Moods'", "Weather's".
const possessive = (name: string) =>
  /s$/.test(name) ? `${name}'` : `${name}'s`;

// Its network, by its app's name, if known: "the Zigbee network".
const network = (app: string | null) =>
  app === null ? "its network" : `the ${app} network`;

export const en = {
  noRoom: "No room",
  offline: "Offline",
  // The detail's header: where the device is and how it is.
  /** Its room and its status: "Office · On". */
  subtitle: (room: string, status: string) => `${room} · ${status}`,
  /**
   * A player's status while others share what it plays, since pausing it
   * pauses them too: "Playing with Office Mini", "Paused with 2 others".
   */
  sharedWith: (status: string, others: readonly string[]) =>
    others.length === 1
      ? `${status} with ${others[0]}`
      : `${status} with ${others.length} others`,
  /** Offline, with when it was last seen: "Offline · Seen 5 minutes ago". */
  offlineSeen: (seen: string) => `Offline · ${seen}`,
  // When a sensor last said something.
  updatedJustNow: "Updated just now",
  updatedMinutesAgo: (minutes: number) =>
    plural("en", minutes, {
      one: "Updated # minute ago",
      other: "Updated # minutes ago",
    }),
  updatedHoursAgo: (hours: number) =>
    plural("en", hours, {
      one: "Updated an hour ago",
      other: "Updated # hours ago",
    }),
  /** Updated a day or more ago: "Updated on 3 Nov". */
  updatedOn: (day: string) => `Updated on ${day}`,
  // The detail's pages.
  pages: {
    thermostat: "Thermostat",
    playing: "Playing",
    remote: "Remote",
    motion: "Motion",
    readings: "Readings",
    fromApps: "From apps",
    /** One app's page, by its title and the app's name: "Presses, from Moods". */
    fromApp: (title: string, app: string) => `${title}, from ${app}`,
    settings: "Settings",
  },
  // Its button for Home, by the dashboard's name.
  onHome: (home: string) => `On ${home}`,
  addTo: (home: string) => `Add to ${home}`,
  /** What pressing it does while it is on, for a screen reader, after "On Home". */
  removeFrom: (home: string) => `, remove from ${home}`,
  notAddedTo: (name: string, home: string) => `${name} wasn't added to ${home}`,
  notTakenOff: (name: string, home: string) =>
    `${name} wasn't taken off ${home}`,
  // Its Settings page, the detail's last: its cards' headings, in Title
  // Case as Settings' are, and their rows.
  settings: {
    general: "General",
    name: "Name",
    room: "Room",
    showAs: "Show as",
    readings: "Readings",
    // Whether a sensor's readings count for its room's and the home's
    // summaries, with what that does under it, by the places it names:
    // "Counts for Laundry and Environment".
    inRoomSummaries: "Include in room summaries",
    countsFor: (places: string) => `Counts for ${places}`,
    leftOutOf: (places: string) => `Left out of ${places}`,
    and: (room: string, category: string) => `${room} and ${category}`,
    motion: "Motion",
    motionSettings: "Motion settings",
    noMotionSettings: "It has none to change",
    // A washing machine's, a dryer's or a dishwasher's, dimmed with why
    // where its plug can't tell.
    runningAndFinishedTitle: "Running and Finished",
    runningAndFinished: "Running and finished",
    noPower: "It doesn't measure power",
    measuresTogether: "It measures its switches together",
    firmwareAndConnection: "Firmware and Connection",
    firmware: "Firmware",
    checkForUpdate: "Check for update",
    checkConnection: "Check connection",
    cancelUpdate: "Cancel update",
    stopUpdate: "Stop update",
    repair: "Repair",
    history: "History",
    keepHistory: "Keep history",
    removeDevice: "Remove device",
    // What a row couldn't do, under its card.
    notMoved: (name: string) => `${name} wasn't moved`,
    /** A type it was to be shown as, by its title: "Desk wasn't shown as Light". */
    notShownAs: (name: string, type: string) =>
      `${name} wasn't shown as ${type}`,
    notIncluded: (name: string) => `${name} wasn't included in room summaries`,
    notLeftOut: (name: string) => `${name} wasn't left out of room summaries`,
    historyNotKept: (name: string) => `${name}'s history still isn't kept`,
    connectionNotChecked: (name: string) =>
      `${name}'s connection wasn't checked`,
    // What a screen reader hears once a check, a stop or a repair ends.
    updateAvailable: (name: string) => `An update is available for ${name}.`,
    upToDate: (name: string) => `${name} is up to date.`,
    didntAnswer: (name: string) => `${name} didn't answer.`,
    connected: (name: string) => `${name} is connected.`,
    updateStopped: (name: string) => `${name}'s update is stopped.`,
    repaired: (name: string) => `${name} is repaired.`,
  },
  // What a plug or a switch is shown as, picked from a dialog: what it
  // powers, grouped by what the choice does, its own type first.
  showAs: {
    title: (name: string) => `Show ${name} as`,
    about: "What it powers. It changes as you choose.",
    light: "Light",
    appliances: "Appliances",
    alwaysOn: "Always on",
    other: "Other",
    // Two Others, told apart for a screen reader by their group.
    otherAppliance: "Other, an appliance",
    otherAlwaysOn: "Other, always on",
    whatIsIt: "What is it?",
    namedAs: (name: string) => `Named ${name}`,
    done: "Done",
  },
  // The page of what must stay on, as a fridge: whether it is on, and
  // turning it off, which asks first, saying what that does.
  alwaysOn: {
    power: "Power",
    on: "On",
    off: "Off",
    turnOff: "Turn off…",
    turnOn: "Turn on",
    question: (name: string) => `Turn off ${name}?`,
    // What turning it off does, by what it is.
    warms: "What's in it starts to warm up.",
    network: `Devices on its network lose their connection, and ${productName} may not reach it to turn it on again.`,
    staysOff: "It stays off until someone turns it on again.",
    confirm: "Turn off",
    cancel: "Cancel",
  },
  // What a plug that measures draws while it is on, after On.
  power: {
    using: (watts: number) =>
      `Using ${number("en", watts, { maximumFractionDigits: watts < 10 ? 1 : 0 })} W`,
    notUsing: "Not using power",
  },
  // When a washing machine, a dryer or a dishwasher finished, as its page
  // says it for the 12 hours its tile says Finished: "Finished at 14:32".
  finished: {
    at: (time: string) => `Finished at ${time}`,
    yesterdayAt: (time: string) => `Finished yesterday at ${time}`,
  },
  // Renaming it, no longer keeping its history and removing it. Its app is
  // named where it is known.
  edit: {
    renameTitle: "Rename this device",
    renameAbout: "Left empty, it is named after its room.",
    forgetTitle: (name: string) => `Stop keeping ${name}'s history?`,
    forgetAbout: `${productName} deletes what it has kept of it, and keeps nothing more until you turn this on again.`,
    removeTitle: (name: string) => `Remove ${name}?`,
    removeAbout: (app: string | null) =>
      `It leaves ${network(app)} and ${productName} forgets it, with its room and name. To use it again, reset it and add it again.`,
    /** One its network no longer has, as after a reset. */
    leftAbout: (app: string | null) =>
      `It isn't paired with ${network(app)} any more, as after a reset, so nothing reaches it. ${productName} forgets it, with its room and name. To keep it instead, reset it and add it again.`,
    // When its driver could not take it off its network.
    didNotAnswer: (name: string) => `${name} did not answer`,
    didNotAnswerAbout: `It may be switched off or out of range. Remove it anyway? ${productName} forgets it, but the device may still try to join until it is reset.`,
    cannotLeave: (name: string, app: string | null) =>
      `${name} cannot leave ${network(app)}`,
    cannotLeaveAbout: (app: string | null) =>
      `${app ?? "Its app"} is not running. Remove it anyway? ${productName} forgets it, but the device may still try to join until it is reset.`,
    name: "Name",
    notRenamed: (name: string) => `${name} wasn't renamed`,
    historyNotDeleted: (name: string) => `${name}'s history wasn't deleted`,
    notRemoved: (name: string) => `${name} wasn't removed`,
    cancel: "Cancel",
    save: "Save",
    deleteHistory: "Delete history",
    deleting: "Deleting…",
    remove: "Remove",
    removeAnyway: "Remove anyway",
    removing: "Removing…",
  },
  // Its line, after its status.
  line: {
    /** Its battery's charge in percent: "Battery 80%". */
    battery: (percent: number) => `Battery ${percent}%`,
    /** A remote's press just now, by the press's name: "Double press just now". */
    pressedJustNow: (press: string) => `${press} just now`,
    /**
     * A sensor left out of its room's summaries, by its room or, in none,
     * by the category: "Not counting for Laundry".
     */
    notCounting: (place: string) => `Not counting for ${place}`,
    /** Its update's progress bar, for a screen reader. */
    updateOf: (name: string) => `${name}'s update`,
  },
  // Choosing its room.
  roomOf: (name: string) => `${name}: room`,
  newRoom: "New room…",
  // Why something done to it didn't go through.
  problems: {
    gone: "It isn't there any more.",
    coreProblem: `${productName} ran into a problem. Try again in a moment.`,
    noAnswer: `${productName} didn't answer. Check that it's on, then try again.`,
    deviceGone: "That device is not there any more.",
    coreProblemNow: `${productName} ran into a problem. Try again.`,
    cantReach: `Can't reach ${productName}. Try again.`,
  },
  // An app's page in its detail, by the app's name and the page's title.
  frame: {
    stopped: (app: string, page: string) =>
      `${possessive(app)} ${page} stopped working`,
    didntOpen: (app: string, page: string) =>
      `${possessive(app)} ${page} didn't open`,
    keepsWorking: (app: string) =>
      `What ${app} adds to the home keeps working.`,
    tryAgain: "Try again",
    opening: (page: string) => `Opening ${page}…`,
    /** The frame, for a screen reader: "Moods: Presses". */
    title: (app: string, page: string) => `${app}: ${page}`,
  },
};
