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
    done: "Done",
  },
  // Wall displays, which show the home without the app, over plain HTTP.
  wallDisplays: {
    title: "Wall Displays",
    connect: "Let wall displays connect",
    connectAbout: `Shows ${productName} on displays that can't run the app. Their connection isn't encrypted, so other devices on your home's network could see what they show.`,
    /** Under the address to type on a display. */
    fixedAddress: `Give ${productName} a fixed address in your router, so displays keep finding it.`,
    /** While the switch's change takes effect. */
    restarting: `${productName} is restarting to apply this. It takes a few seconds.`,
    /** Under the switch, when another app holds the port. */
    portTaken:
      "Another app already uses the port wall displays connect to. Stop it, then try again.",
    notOn: "Couldn't let wall displays connect",
    notOff: "Couldn't stop wall displays connecting",
    /** In a display's Details while displays are off. */
    off: "Wall displays are off",
    /** In a display's row while displays are off, in place of when it was used. */
    listOff: "Displays off",
    turnOffTitle: "Turn off wall displays?",
    /** The displays paired, listed. */
    turnOffAbout: (displays: string, count: number) =>
      `${displays} ${count === 1 ? "stops" : "stop"} showing ${productName} until you turn this on again.`,
    /** Added when the dialog is open on a wall display itself. */
    thisDisplayToo: `This display stops showing ${productName} too.`,
    turnOff: "Turn off",
    /** A display's platform, in its line and when approving it. */
    wallDisplay: "Wall display",
    notEncrypted: (address: string) =>
      `Connects without encryption, from ${address}`,
    /** The second switch, shown while displays may connect. */
    homeAssistant: "Home Assistant compatibility",
    homeAssistantAbout:
      "For displays that only connect to Home Assistant, such as Shelly's. It adds a second address for them.",
    /** Under the second address. */
    homeAssistantAddress: "Enter it where the display asks for Home Assistant.",
    /** Under the second switch, when another app holds Home Assistant's port. */
    homeAssistantPortTaken:
      "Another app, such as Home Assistant, already uses port 8123. Stop it, then try again.",
    homeAssistantNotOn: "Couldn't turn on Home Assistant compatibility",
    homeAssistantNotOff: "Couldn't turn off Home Assistant compatibility",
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
