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
  wallDisplays: {
    title: "Wanddisplays",
    connect: "Wanddisplays verbinden lassen",
    connectAbout: `Zeigt ${productName} auf Displays, auf denen die App nicht läuft. Ihre Verbindung ist nicht verschlüsselt, daher könnten andere Geräte in deinem Heimnetz sehen, was sie zeigen.`,
    fixedAddress: `Gib ${productName} in deinem Router eine feste Adresse, damit Displays es immer finden.`,
    restarting: `${productName} startet neu, um das zu übernehmen. Das dauert ein paar Sekunden.`,
    portTaken:
      "Eine andere App nutzt den Port schon, über den sich Wanddisplays verbinden. Beende sie und versuch es noch einmal.",
    notOn: "Wanddisplays konnten nicht zugelassen werden",
    notOff: "Wanddisplays konnten nicht getrennt werden",
    off: "Wanddisplays sind aus",
    turnOffTitle: "Wanddisplays ausschalten?",
    turnOffAbout: (displays, count) =>
      `${displays} ${count === 1 ? "zeigt" : "zeigen"} ${productName} nicht mehr, bis du das wieder einschaltest.`,
    thisDisplayToo: `Auch dieses Display zeigt ${productName} dann nicht mehr.`,
    turnOff: "Ausschalten",
    wallDisplay: "Wanddisplay",
    notEncrypted: (address) =>
      `Verbindet sich ohne Verschlüsselung, von ${address}`,
    homeAssistant: "Home-Assistant-Kompatibilität",
    homeAssistantAbout:
      "Für Displays, die sich nur mit Home Assistant verbinden, etwa die von Shelly. Dafür kommt eine zweite Adresse hinzu.",
    homeAssistantAddress:
      "Gib sie dort ein, wo das Display nach Home Assistant fragt.",
    homeAssistantPortTaken:
      "Eine andere App, etwa Home Assistant, nutzt Port 8123 schon. Beende sie und versuch es noch einmal.",
    homeAssistantNotOn:
      "Home-Assistant-Kompatibilität konnte nicht eingeschaltet werden",
    homeAssistantNotOff:
      "Home-Assistant-Kompatibilität konnte nicht ausgeschaltet werden",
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
