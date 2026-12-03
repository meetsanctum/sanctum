import type { Platform } from "@meetsanctum/auth-protocol";
import { plural } from "@meetsanctum/app-sdk/words";

import { en as auth } from "./auth/words.en";
import { productName } from "./brand";

// What Settings → Linked Devices says in English: each device's line, its
// menu, renaming and signing it out, and its Effects and motion; and how
// each platform a device runs on is named.

export const en = {
  addShared: "Add a shared device",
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
  // When a device was last seen.
  neverSeen: "Never seen",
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
  // What a device's line says it draws with, where something is reduced.
  reducedBoth: "Reduced effects and motion",
  reducedEffects: "Reduced effects",
  reducedMotion: "Reduced motion",
  // The menu of a device, named by the device and whose it is.
  moreOf: (device: string) => `${device}: more`,
  moreOfPersons: (device: string, person: string) =>
    `${device}, ${person}: more`,
  moreOfShared: (device: string) => `${device}, shared: more`,
  rename: "Rename",
  effectsAndMotion: "Effects and motion",
  signOut: "Sign out",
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
    /** How a device draws Sanctum, by the device's name. */
    about: (device: string) =>
      `How ${productName} is drawn on ${device}. Everything works the same either way.`,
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
  platforms: {
    macos: "macOS",
    windows: "Windows",
    linux: "Linux",
    ios: "iOS",
    android: "Android",
    web: "Web browser",
  } satisfies Record<Platform, string>,
};
