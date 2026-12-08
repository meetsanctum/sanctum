import type { CapabilityKind } from "@meetsanctum/app-sdk";
import { plural } from "@meetsanctum/app-sdk/words";

import { failureWindow } from "./app-state-words.en";
import { productName } from "./brand";

// What adding and managing apps says in English: Apps and pinning, the sheet
// that adds an app, an app's settings page (its permissions, what it adds,
// how it's running, Go back, Turn off and Remove), deleting a removed app's
// data, the page for an app without its own, and an app's page in a frame.

// "Weather's", and "Moods'" for a name that ends in s.
const possessive = (name: string) =>
  /s$/.test(name) ? `${name}'` : `${name}'s`;

const counts = [
  "no",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
];
const count = (value: number) => counts[value] ?? `${value}`;

export const en = {
  turnOff: "Turn off",

  // Apps, and pinning apps to the sidebar.
  page: {
    pinHint:
      "Pinned apps sit at the top of the sidebar, four to a row and in this order, on every device in the home. Press an app to pin or unpin it. Drag a pinned app to move it.",
    pinned: "Pinned",
    nothingPinned: "Nothing is pinned yet.",
    notPinned: "Not pinned",
    allPinned: "Every app is pinned.",
    pin: (app: string) => `Pin ${app}`,
    unpin: (app: string) => `Unpin ${app}`,
    /** A pinned app's description, for a screen reader. */
    moveHint: "Arrow keys move it.",
    /** A pinned app moved, for a screen reader: "Moods, 3 of 4". */
    moved: (app: string, position: number, count: number) =>
      `${app}, ${position} of ${count}`,
    search: "Search apps",
    noMatch: (query: string) => `No apps match “${query}”.`,
    starting: "Your apps are still starting. They'll show here in a moment.",
  },

  // The sheet that adds an app.
  add: {
    notKnown: "Not known now",
    /** Its memory or storage: "Up to 60 MB". */
    upTo: (size: string) => `Up to ${size}`,
    about: (size: string) => `About ${size}`,
    updateSanctum: `Update ${productName}`,
    needsNewer: (app: string) => `${app} needs a newer ${productName}`,
    updateThenAdd: (app: string) => `Update ${productName}, then add ${app}.`,
    outOfDate: (app: string) => `${app} is out of date`,
    newerWithUpdate: (app: string) =>
      `A newer ${app} comes with an update of ${productName}. Update ${productName}, then add ${app}.`,
    notEnoughMemory: (app: string) => `Not enough memory for ${app}`,
    turnOffAnApp: (app: string) =>
      `To add ${app}, turn off an app you don't use. Your other apps take the memory ${app} needs.`,
    showApps: "Show apps",
    moreMemoryThan: (app: string) =>
      `${app} needs more memory than ${productName} can give it.`,
    notEnoughStorage: (app: string) => `Not enough storage for ${app}`,
    /** What to free, as "1.2 GB". */
    freeUp: (app: string, amount: string) =>
      `To add ${app}, free up ${amount}. ${productName} keeps some storage free for updates and for your other apps.`,
    freeUpSome: (app: string) =>
      `To add ${app}, free up some storage. ${productName} keeps some storage free for updates and for your other apps.`,
    freeUpSpace: "Free up space",
    couldntAdd: (app: string) => `Couldn't add ${app}`,
    changedMeanwhile:
      "It changed meanwhile, as when it was added on another device. Close this and look again.",
    cantAddNow: `${productName} can't add it now. Close this and look again.`,
    didntStart: (app: string) => `${app} didn't start`,
    addedNotStarted: `It's added, but ${productName} couldn't start it. It tries again when it restarts.`,
    didntClose: "This didn't close",
    question: (app: string) => `Add ${app}?`,
    needs: "It needs these to work:",
    /** Over the permissions it starts with that it could do without. */
    startsWith: (count: number) =>
      count === 1
        ? "It starts with this too, which you can switch off in its settings:"
        : "It starts with these too, which you can switch off in its settings:",
    adding: "Adding…",
    add: "Add",
  },

  // An app's permissions, on its settings page and in the sheet that asks.
  permissions: {
    title: "Permissions",
    hint: "Switch any off at any time",
    /** When the app asks for one that's off, in the app's words: "when you …". */
    asked: (when: string) => `Asked ${when}.`,
    needed: "Needed",
    couldntConfirm: (permission: string, granting: boolean) =>
      `Couldn't confirm whether “${permission}” was turned ${granting ? "on" : "off"}`,
    checkIn: (app: string) => `Check this permission in ${app} settings.`,
    notSwitched: (permission: string, granting: boolean) =>
      `“${permission}” wasn't turned ${granting ? "on" : "off"}`,
    notGivenInTime: (app: string) =>
      `${productName} couldn't give it to ${app} in time.`,
    notTakenInTime: (app: string) =>
      `${productName} couldn't take it back in time, so ${app} still has it.`,
    underWay: (app: string) =>
      `Another change to ${app} is still under way. Try again in a moment.`,
    turnOffQuestion: (permission: string, app: string) =>
      `Turn off “${permission}” for ${app}?`,
    pauses: (app: string) =>
      `${app} needs it to work. It pauses until you turn this back on.`,
    /**
     * A permission's title inside the sheet's question: "see your lights".
     * English titles start with a capital only because they start a line.
     */
    inQuestion: (title: string) =>
      `${title}`.replace(/^./, (first) => first.toLowerCase()),
    /** The question, with the titles inQuestion gives, as one list. */
    allow: (app: string, titles: string) => `Allow ${app} to ${titles}?`,
    switchOffAgain: (app: string, count: number) =>
      `You can switch ${count === 1 ? "it" : "them"} off again in ${app} settings.`,
    notNow: "Not now",
    allowButton: "Allow",
  },

  // What an app adds to the home, on its settings page.
  adds: {
    /** What people call devices of each kind, as the sidebar's categories do. */
    kinds: {
      light: { one: "light", other: "lights", first: "Lights" },
      switch: { one: "switch", other: "switches", first: "Switches" },
      button: { one: "remote", other: "remotes", first: "Remotes" },
      sensor: { one: "sensor", other: "sensors", first: "Sensors" },
      motion: {
        one: "motion sensor",
        other: "motion sensors",
        first: "Motion sensors",
      },
      contact: {
        one: "contact sensor",
        other: "contact sensors",
        first: "Contact sensors",
      },
      media: {
        one: "media player",
        other: "media players",
        first: "Media players",
      },
      audio: {
        one: "smart speaker",
        other: "smart speakers",
        first: "Smart speakers",
      },
      thermostat: {
        one: "thermostat",
        other: "thermostats",
        first: "Thermostats",
      },
      power: {
        one: "power meter",
        other: "power meters",
        first: "Power meters",
      },
    } satisfies Record<
      CapabilityKind,
      { one: string; other: string; first: string }
    >,
    devicesItBrings: "Devices It Brings",
    addThem: "Add them in Settings → Devices",
    widget: "Widget",
    widgets: "Widgets",
    drawnFromSample: "Drawn from its sample",
    onHome: "On Home, after the rooms",
    onHomeOnce: (app: string) => `On Home once ${app} shows it`,
    /** A widget's size in Home's cells. */
    cells: (columns: number, rows: number) =>
      columns === rows
        ? `${count(columns)} cells square`
        : `${count(columns)} cells wide, ${count(rows)} high`,
    widgetPreview: (widget: string) =>
      `A preview of the ${widget} card, with sample content`,
    roomSection: "Room Section",
    drawnFromSamples: "Drawn from its samples",
    inNoRoom: "In no room yet",
    inRooms: (rooms: number) =>
      `In ${plural("en", rooms, { one: "# room", other: "# rooms" })}, in each room's row`,
    /** A sample tile that's on, for a screen reader. */
    sampleOn: (tile: string) => `${tile}, which is on`,
    /** The samples are a list of the tiles' names. */
    tilesPreview: (app: string, samples: string) =>
      `A preview of ${possessive(app)} tiles in a room's row: ${samples}`,
    buttonsPreview: (app: string, samples: string) =>
      `A preview of ${possessive(app)} buttons in a room's row: ${samples}`,
    /** The room a preview shows when the home has none. */
    livingRoom: "Living room",
    devicePages: "Device Pages",
    /** A page on its own devices, by how many it brought. */
    inOwnDetail: (devices: number) =>
      devices === 0
        ? "In the detail of the devices it brings"
        : `In the detail of the ${devices === 1 ? "device" : `${devices} devices`} it brings`,
    /** A page on devices of kinds, as a list of their nouns. */
    inKindsDetail: (kinds: string) => `In the detail of ${kinds}`,
    inYourDetail: (devices: number, kinds: string) =>
      devices === 1
        ? `In the detail of your ${kinds}`
        : `In the detail of your ${devices} ${kinds}`,
    workflowPieces: "Workflow Pieces",
    withSampleValues: "With sample values",
    pieceKinds: {
      triggers: "Trigger",
      conditions: "Condition",
      steps: "Step",
    },
    usedBy: (automations: number) =>
      automations === 0
        ? "Used by no automation yet"
        : `Used by ${plural("en", automations, { one: "# automation", other: "# automations" })}`,
    shares: "Information It Shares",
    sharesHint: "Other apps read it with your permission",
    readByNone: "Read by no other app yet",
    /** The apps that read it, as a list of their names. */
    readBy: (apps: string) => `Read by ${apps}`,
  },

  // How an app in its own container is running.
  running: {
    title: "How It's Running",
    underOnePercent: "Under 1%",
    noneLately: "None lately",
    recent: (restarts: number) => `${restarts} in ${failureWindow}`,
    /** The last restart, with what stopped it in a clause: "it ran out of memory". */
    lastToday: (time: string, failure: string) => `Last at ${time}: ${failure}`,
    lastOn: (day: string, time: string, failure: string) =>
      `Last on ${day} at ${time}: ${failure}`,
    onlyItRestarts: (app: string) =>
      `Only ${app} restarts, never the rest of your home`,
    memoryLimit: (megabytes: number) =>
      `Up to ${megabytes} MB. It restarts if it needs more.`,
    processor: "Processor",
    halfCore: "Up to half of one core",
    restarts: "Restarts",
    data: "Its data",
    dataLimit: (megabytes: number) => `Its own space, up to ${megabytes} MB`,
    lastUpdate: "Its last update",
    lastUpdateFrom: (version: string, day: string) =>
      `From ${version} on ${day}. Its data from before then is kept until its next update.`,
  },

  // Going back from an app's last update.
  goBack: {
    /** What's lost, what stays and how long it lasts. */
    text: (day: string, version: string, current: string) =>
      `Its data returns to how it was before the update on ${day}, so anything it has saved since is lost, and automations that use it may need changing. Settings you've chosen stay where ${version} can use them. It stays on ${version} until a version newer than ${current} arrives.`,
    to: (version: string) => `Go back to ${version}`,
    didntGoBack: (app: string, version: string) =>
      `${app} didn't go back to ${version}`,
    question: (app: string, version: string) => `Go back to ${app} ${version}?`,
    goBack: "Go back",
  },

  // Turning an app off, from its settings.
  turnOffApp: (app: string) => `Turn off ${app}`,
  notTurnedOff: (app: string) => `${app} wasn't turned off`,
  turnOffQuestion: (app: string) => `Turn off ${app}?`,

  // Removing an app, and what goes with it.
  remove: {
    devices: (devices: number) =>
      plural("en", devices, {
        one: "Its device leaves your home.",
        other: "Its # devices leave your home.",
      }),
    widgets: (widgets: number) =>
      plural("en", widgets, {
        one: "Its widget leaves Home.",
        other: "Its # widgets leave Home.",
      }),
    roomSections: "What it shows in rooms goes too.",
    automations: (automations: number) =>
      plural("en", automations, {
        one: "# automation uses it:",
        other: "# automations use it:",
      }),
    /** The automations' names as a list, then what happens to them. */
    automationsOff: (names: string, automations: number, app: string) =>
      automations === 1
        ? `${names}. It turns off and says ${app} is missing.`
        : `${names}. They turn off and say ${app} is missing.`,
    backWithDevices:
      "If you add it back within 30 days, its devices, their rooms and history and its settings come back as they were.",
    back: "If you add it back within 30 days, its settings come back as they were.",
    couldntCheck: (app: string) => `Couldn't check what goes with ${app}`,
    notRemoved: (app: string) => `${app} wasn't removed`,
    changingVersion: "It's changing version. Try again once it's done.",
    app: (app: string) => `Remove ${app}`,
    question: (app: string) => `Remove ${app}?`,
    removing: "Removing…",
    remove: "Remove",
  },

  // Deleting a removed app's data at once.
  deleteData: {
    devices:
      "Its devices, their history and its settings are deleted, so adding it back means adding every device again.",
    settings:
      "Its settings and what it saved are deleted, so adding it back starts it afresh.",
    network: (app: string) =>
      `Unless another app uses its network, that's erased too, so every ${app} device has to be paired again.`,
    ollama:
      "Unless another app uses Ollama, its downloaded models are deleted too.",
    notAllDeleted: (app: string) =>
      `${possessive(app)} data wasn't all deleted`,
    cantNow: `Some may already be gone. ${productName} can't delete the rest right now. Try again in a moment. If it still doesn't work, check for an update.`,
    /** Why it stopped, in the problem's words. */
    someGone: (reason: string) => `Some may already be gone. ${reason}`,
    now: (app: string) => `Delete ${app}'s data now`,
    question: (app: string) => `Delete ${app}'s data?`,
    deleting: "Deleting…",
    delete: "Delete",
  },

  // The page for an app without its own.
  lookForUpdates: "Look for updates",
  whatItDoes: "What it does",
  showDevices: "Show devices",

  // An app's page in a frame.
  frame: {
    slow: (app: string) => `Opening ${app} is taking longer than usual.`,
    stopped: (app: string) => `${possessive(app)} page stopped working`,
    didntOpen: (app: string) => `${possessive(app)} page didn't open`,
  },
};
