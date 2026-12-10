import type { Platform } from "@meetsanctum/auth-protocol";
import { plural } from "@meetsanctum/app-sdk/words";

import { en as auth } from "./auth/words.en";
import { productName } from "./brand";

// What Settings → Linked Devices says in English: each device's row, its
// Details with renaming and signing it out and its Effects and motion; and
// how each platform a device runs on is named.

export const en = {
  addShared: "Add a shared device",
  /** The card over the device this page is open on, and over the rest. */
  thisDevice: "This Device",
  otherDevices: "Other Devices",
  /** What pressing a device's row opens. */
  details: "Details",
  /** A device's row, spoken: its name and kind, whose it is and when it was seen. */
  detailsOf: (device: string, kind: string, whose: string, seen: string) =>
    `${device}, ${kind}, ${whose}, ${seen}: details`,
  /** Whose a device is, leading its line: a shared one's. */
  shared: "Shared",
  /** A personal device whose person isn't known. */
  personal: "Personal",
  used: {
    current: "This device",
    connected: "Connected now",
    never: "Not used yet",
    today: "Used today",
    yesterday: "Used yesterday",
    on: (day: string) => `Used on ${day}`,
  },
  // When a device was last seen: in its row to the day, elsewhere counted
  // back.
  neverSeen: "Never seen",
  seenToday: "Seen today",
  seenYesterday: "Seen yesterday",
  seenJustNow: "Seen just now",
  seenMinutesAgo: (minutes: number) =>
    plural("en", minutes, {
      one: "Seen # minute ago",
      other: "Seen # minutes ago",
    }),
  seenHoursAgo: (hours: number) =>
    plural("en", hours, {
      one: "Seen an hour ago",
      other: "Seen # hours ago",
    }),
  /** Seen a day or more ago: "Seen on 3 Nov". */
  seenOn: (day: string) => `Seen on ${day}`,
  // A device's Details: what is known of it, each fact by its label.
  facts: {
    belongsTo: "Belongs to",
    device: "Device",
    lastSeen: "Last seen",
    connection: "Connection",
    address: "Address",
    added: "Added",
    /** Last seen, for a device connected now or the one the page is open on. */
    now: "Now",
    never: "Never",
    justNow: "Just now",
    minutesAgo: (minutes: number) =>
      plural("en", minutes, {
        one: "# minute ago",
        other: "# minutes ago",
      }),
    hoursAgo: (hours: number) =>
      plural("en", hours, {
        one: "An hour ago",
        other: "# hours ago",
      }),
    encrypted: "Encrypted",
    notEncrypted: "Not encrypted",
  },
  rename: "Rename",
  /** The field the title becomes while a device is renamed. */
  newName: "New name",
  /** The heading over a device's two switches in its Details. */
  effectsAndMotion: "Effects and Motion",
  /** The heading over a device's big lights switch in its Details. */
  extras: "Extras",
  signOut: "Sign out",
  /** In this device's Details, in place of Sign out. */
  signOutHere:
    "To sign out of this device, use your menu at the bottom of the sidebar.",
  // Renaming a device or signing it out.
  renameTitle: "Rename this device",
  renameAbout: "The name shows here and in the activity log.",
  signOutTitle: (device: string) => `Sign out ${device}?`,
  signOutShared: `Any AI agents added from this device lose access and must be set up again. To use the device again, choose your home on it, then ${auth.everyone}, and approve its new code.`,
  /** A personal device's person, by their first name. */
  signsInAgain: (person: string) => `${person} signs in again to use it.`,
  itsPersonSignsInAgain: "Its person signs in again to use it.",
  name: "Name",
  cancel: "Cancel",
  save: "Save",
  notRenamed: (device: string) => `${device} wasn't renamed`,
  notSignedOut: (device: string) => `${device} wasn't signed out`,
  // A device's Effects and motion.
  drawing: {
    /** The home's core can't take the switches. */
    needsUpdate: `Update ${productName} in your home to change these settings.`,
    reduceEffects: "Reduce effects",
    reduceEffectsAbout:
      "Without blur, fades or shadows, for a device that feels slow.",
    reduceMotion: "Reduce motion",
    reduceMotionAbout:
      "Things appear and change in place, without sliding, zooming or flying in.",
    effectsNotOn: "Reduce effects wasn't turned on",
    effectsNotOff: "Reduce effects wasn't turned off",
    motionNotOn: "Reduce motion wasn't turned on",
    motionNotOff: "Reduce motion wasn't turned off",
    bigLightsSwitch: "Big lights switch",
    bigLightsSwitchAbout:
      "Each room's page starts with one big switch for its lights, easy to hit without looking.",
    bigLightsSwitchNotOn: "Big lights switch wasn't turned on",
    bigLightsSwitchNotOff: "Big lights switch wasn't turned off",
    done: "Done",
  },
  // Devices without the app, which show the home in a web browser, over
  // plain HTTP: their page in Settings and their side of Add a shared
  // device.
  withoutApp: {
    /** What they do, under the switch and under their row on Linked Devices. */
    about: `Use ${productName} in a web browser, on devices that can't run the app.`,
    /** Their row's state on Linked Devices. */
    allowed: "Allowed",
    notAllowed: "Not allowed",
    allow: "Allow devices without the app",
    notEncryptedNote:
      "Their connection isn't encrypted. Other devices on your home's network could see what they show.",
    addTitle: "Add a Device",
    stepOpen: "On the device, open one of these addresses.",
    /** The addresses, each by where it's entered. */
    inBrowser: "In a web browser",
    asksForHomeAssistant: "Where it asks for Home Assistant",
    stepCode: "The device shows a code.",
    stepEnter: "Enter the code to add it.",
    enterCode: "Enter a code",
    /** Under the steps. */
    fixedAddress: `Give ${productName} a fixed address in your router, so devices keep finding it.`,
    /** While a switch's change takes effect. */
    restarting: `${productName} is restarting to apply this. It takes a few seconds.`,
    /** Under the switch, when another app holds the port. */
    portTaken:
      "Another app already uses the port these devices connect to. Stop it, then try again.",
    notOn: "Couldn't allow devices without the app",
    notOff: "Couldn't stop allowing devices without the app",
    /** In such a device's Details while they aren't allowed. */
    off: "Devices without the app aren't allowed",
    /** In such a device's row while they aren't allowed, in place of when it was seen. */
    listOff: "Not allowed",
    turnOffTitle: "Stop allowing devices without the app?",
    /** The devices added, listed. */
    turnOffAbout: (devices: string, count: number) =>
      `${devices} ${count === 1 ? "stops" : "stop"} showing ${productName} until you allow these devices again.`,
    /** Added when the question is asked on such a device itself. */
    thisDeviceToo: `This device stops showing ${productName} too.`,
    turnOff: "Stop allowing",
    /** When approving one: it connects without encryption, and from where. */
    notEncrypted: (address: string) =>
      `Connects without encryption, from ${address}`,
    homeAssistantTitle: "Home Assistant",
    /** The second switch, shown while they're allowed. */
    homeAssistant: "Connect as Home Assistant",
    homeAssistantAbout:
      "For displays that only connect to Home Assistant, such as Shelly's.",
    /** Under the second switch, when another app holds Home Assistant's port. */
    homeAssistantPortTaken:
      "Another app, such as Home Assistant, already uses port 8123. Stop it, then try again.",
    homeAssistantNotOn: "Couldn't turn on Connect as Home Assistant",
    homeAssistantNotOff: "Couldn't turn off Connect as Home Assistant",
    // Add a shared device's two sides.
    /** What names the two sides, for a screen reader. */
    kind: `How the device shows ${productName}`,
    withApp: "With the app",
    withoutApp: "Without the app",
    /** On the Without the app side. */
    openAbout:
      "On the device, open one of these addresses. Enter the code it shows.",
    /** On the Without the app side, while they aren't allowed. */
    allowFirst: `To add a device without the app, first allow these devices. They use ${productName} in a web browser.`,
    allowNow: "Allow",
    /** Under the addresses, while Sanctum doesn't connect as Home Assistant. */
    homeAssistantNeeded:
      "A display that asks for Home Assistant needs Connect as Home Assistant.",
    turnItOn: "Turn it on",
  },
  platforms: {
    macos: "macOS",
    windows: "Windows",
    linux: "Linux",
    ios: "iOS",
    android: "Android",
    web: "Web browser",
  } satisfies Record<Platform, string>,
};
