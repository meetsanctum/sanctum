import { plural, type Words } from "@meetsanctum/app-sdk/words";

import { de as auth } from "./auth/words.de";
import { productName } from "./brand";
import type { en } from "./linked-devices-words.en";

// What Settings → Linked Devices says in German, and how each platform is
// named.

export const de: Words<typeof en> = {
  addShared: "Gemeinsames Gerät hinzufügen",
  thisDevice: "Dieses Gerät",
  otherDevices: "Andere Geräte",
  details: "Details",
  detailsOf: (device, kind, whose, seen) =>
    `${device}, ${kind}, ${whose}, ${seen}: Details`,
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
  seenToday: "Heute gesehen",
  seenYesterday: "Gestern gesehen",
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
  facts: {
    belongsTo: "Gehört zu",
    device: "Gerät",
    lastSeen: "Zuletzt gesehen",
    connection: "Verbindung",
    address: "Adresse",
    added: "Hinzugefügt",
    now: "Jetzt",
    never: "Nie",
    justNow: "Gerade eben",
    minutesAgo: (minutes) =>
      plural("de", minutes, {
        one: "Vor # Minute",
        other: "Vor # Minuten",
      }),
    hoursAgo: (hours) =>
      plural("de", hours, {
        one: "Vor einer Stunde",
        other: "Vor # Stunden",
      }),
    encrypted: "Verschlüsselt",
    notEncrypted: "Nicht verschlüsselt",
  },
  rename: "Umbenennen",
  newName: "Neuer Name",
  effectsAndMotion: "Effekte und Bewegung",
  extras: "Extras",
  signOut: "Abmelden",
  signOutHere:
    "Um dieses Gerät abzumelden, nutze dein Menü unten in der Seitenleiste.",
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
    bigLightsSwitch: "Großer Lichtschalter",
    bigLightsSwitchAbout:
      "Die Seite jedes Raums beginnt mit einem großen Schalter für sein Licht, leicht zu treffen, ohne hinzusehen.",
    bigLightsSwitchNotOn: "„Großer Lichtschalter“ wurde nicht eingeschaltet",
    bigLightsSwitchNotOff: "„Großer Lichtschalter“ wurde nicht ausgeschaltet",
    done: "Fertig",
  },
  withoutApp: {
    about: `Nutze ${productName} in einem Webbrowser, auf Geräten, auf denen die App nicht läuft.`,
    allowed: "Zugelassen",
    notAllowed: "Nicht zugelassen",
    allow: "Geräte ohne App zulassen",
    notEncryptedNote:
      "Ihre Verbindung ist nicht verschlüsselt. Andere Geräte in deinem Heimnetz könnten sehen, was sie zeigen.",
    addTitle: "Gerät hinzufügen",
    stepOpen: "Öffne auf dem Gerät eine dieser Adressen.",
    inBrowser: "In einem Webbrowser",
    asksForHomeAssistant: "Wo es nach Home Assistant fragt",
    stepCode: "Das Gerät zeigt einen Code.",
    stepEnter: "Gib den Code ein, um es hinzuzufügen.",
    enterCode: "Code eingeben",
    fixedAddress: `Gib ${productName} in deinem Router eine feste Adresse, damit Geräte es immer finden.`,
    restarting: `${productName} startet neu, um das zu übernehmen. Das dauert ein paar Sekunden.`,
    portTaken:
      "Eine andere App nutzt den Port schon, über den sich diese Geräte verbinden. Beende sie und versuch es noch einmal.",
    notOn: "Geräte ohne App konnten nicht zugelassen werden",
    notOff: "Zulassung für Geräte ohne App konnte nicht beendet werden",
    off: "Geräte ohne App sind nicht zugelassen",
    listOff: "Nicht zugelassen",
    turnOffTitle: "Geräte ohne App nicht mehr zulassen?",
    turnOffAbout: (devices, count) =>
      `${devices} ${count === 1 ? "zeigt" : "zeigen"} ${productName} nicht mehr, bis du diese Geräte wieder zulässt.`,
    thisDeviceToo: `Auch dieses Gerät zeigt ${productName} dann nicht mehr.`,
    turnOff: "Nicht mehr zulassen",
    notEncrypted: (address) =>
      `Verbindet sich ohne Verschlüsselung, von ${address}`,
    homeAssistantTitle: "Home Assistant",
    homeAssistant: "Als Home Assistant verbinden",
    homeAssistantAbout:
      "Für Displays, die sich nur mit Home Assistant verbinden, etwa die von Shelly.",
    homeAssistantPortTaken:
      "Eine andere App, etwa Home Assistant, nutzt Port 8123 schon. Beende sie und versuch es noch einmal.",
    homeAssistantNotOn:
      "„Als Home Assistant verbinden“ konnte nicht eingeschaltet werden",
    homeAssistantNotOff:
      "„Als Home Assistant verbinden“ konnte nicht ausgeschaltet werden",
    kind: `Wie das Gerät ${productName} zeigt`,
    withApp: "Mit der App",
    withoutApp: "Ohne App",
    openAbout:
      "Öffne auf dem Gerät eine dieser Adressen. Gib den Code ein, den es zeigt.",
    allowFirst: `Um ein Gerät ohne App hinzuzufügen, lass diese Geräte zuerst zu. Sie nutzen ${productName} in einem Webbrowser.`,
    allowNow: "Zulassen",
    homeAssistantNeeded:
      "Ein Display, das nach Home Assistant fragt, braucht „Als Home Assistant verbinden“.",
    turnItOn: "Einschalten",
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
