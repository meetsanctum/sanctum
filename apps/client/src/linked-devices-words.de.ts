import { plural, type Words } from "@meetsanctum/app-sdk/words";

import { de as auth } from "./auth/words.de";
import { productName } from "./brand";
import type { en } from "./linked-devices-words.en";

// What Settings → Linked Devices says in German, and how each platform is
// named.

export const de: Words<typeof en> = {
  addShared: "Gemeinsames Gerät hinzufügen",
  shared: "Gemeinsam",
  personal: "Persönlich",
  used: {
    current: "Dieses Gerät",
    connected: "Jetzt verbunden",
    never: "Noch nicht verwendet",
    today: "Heute verwendet",
    yesterday: "Gestern verwendet",
    on: (day) => `Am ${day} verwendet`,
  },
  neverSeen: "Nie gesehen",
  seenJustNow: "Gerade eben gesehen",
  seenMinutesAgo: (minutes) =>
    plural("de", minutes, {
      one: "Vor # Minute gesehen",
      other: "Vor # Minuten gesehen",
    }),
  seenHoursAgo: (hours) =>
    plural("de", hours, {
      one: "Vor einer Stunde gesehen",
      other: "Vor # Stunden gesehen",
    }),
  seenOn: (day) => `Am ${day} gesehen`,
  reducedBoth: "Effekte und Bewegung reduziert",
  reducedEffects: "Effekte reduziert",
  reducedMotion: "Bewegung reduziert",
  moreOf: (device) => `Mehr zu ${device}`,
  moreOfPersons: (device, person) => `Mehr zu ${device}, ${person}`,
  moreOfShared: (device) => `Mehr zu ${device}, gemeinsam`,
  rename: "Umbenennen",
  effectsAndMotion: "Effekte und Bewegung",
  signOut: "Abmelden",
  renameTitle: "Dieses Gerät umbenennen",
  renameAbout: "Der Name erscheint hier und im Aktivitätsprotokoll.",
  signOutTitle: (device) => `${device} abmelden?`,
  signOutShared: `KI-Agenten, die auf diesem Gerät hinzugefügt wurden, verlieren den Zugriff und müssen neu eingerichtet werden. Um das Gerät wieder zu verwenden, wähle darauf dein Zuhause, dann „${auth.everyone}“, und bestätige seinen neuen Code.`,
  signsInAgain: (person) =>
    `${person} meldet sich erneut an, um es zu verwenden.`,
  itsPersonSignsInAgain:
    "Die Person, der es gehört, meldet sich erneut an, um es zu verwenden.",
  name: "Name",
  cancel: "Abbrechen",
  save: "Sichern",
  notRenamed: (device) => `${device} wurde nicht umbenannt`,
  notSignedOut: (device) => `${device} wurde nicht abgemeldet`,
  drawing: {
    about: (device) =>
      `Wie ${productName} auf ${device} dargestellt wird. Alles funktioniert so oder so gleich.`,
    needsUpdate: `Aktualisiere ${productName} in deinem Zuhause, um diese Einstellungen zu ändern.`,
    reduceEffects: "Effekte reduzieren",
    reduceEffectsAbout:
      "Ohne Unschärfe, Überblendungen oder Schatten, für ein Gerät, das sich langsam anfühlt.",
    reduceMotion: "Bewegung reduzieren",
    reduceMotionAbout:
      "Dinge erscheinen und ändern sich an Ort und Stelle, ohne zu gleiten, zu zoomen oder hereinzufliegen.",
    effectsNotOn: "„Effekte reduzieren“ wurde nicht eingeschaltet",
    effectsNotOff: "„Effekte reduzieren“ wurde nicht ausgeschaltet",
    motionNotOn: "„Bewegung reduzieren“ wurde nicht eingeschaltet",
    motionNotOff: "„Bewegung reduzieren“ wurde nicht ausgeschaltet",
    done: "Fertig",
  },
  platforms: {
    macos: "macOS",
    windows: "Windows",
    linux: "Linux",
    ios: "iOS",
    android: "Android",
    web: "Webbrowser",
  },
};
