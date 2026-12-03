import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./add-devices-words.en";
import { productName } from "./brand";
import { de as devicePage } from "./device-page-words.de";
import { de as devicesSettings } from "./devices-settings-words.de";
import { de as placesSettings } from "./places-settings-words.de";
import { de as repair } from "./repair-words.de";

// What adding devices says in German.

const minutes = (seconds: number) =>
  plural("de", Math.round(seconds / 60), {
    one: "# Minute",
    other: "# Minuten",
  });

const running = (apps: string, count: number) =>
  `${apps} ${count === 1 ? "läuft" : "laufen"}`;

const devicesOf = (app: string | null) =>
  app ? `${app}-Geräte` : "Neue Geräte";

export const de: Words<typeof en> = {
  addDevices: devicesSettings.addDevices,
  devicesFound: "Gefundene Geräte",
  found: devicesSettings.found,
  noneFound: "Keine gefunden",
  add: devicesSettings.add,
  adding: "Wird hinzugefügt …",
  addNamed: devicesSettings.addFound,
  added: "Hinzugefügt",
  checking: repair.checking,
  asking: repair.asking,
  continue: repair.continue,
  stopping: "Wird gestoppt …",
  notSupported: devicesSettings.notSupported,
  tryInAMoment: "Versuch es gleich noch einmal.",

  whatAreYouAdding: "Was fügst du hinzu?",
  appsDidntLoad: "Die Apps dieses Zuhauses wurden nicht geladen",
  openAppsToSee: "Öffne „Apps“, um zu sehen, welche laufen.",
  openApps: "Apps öffnen",
  notSetUp: "Nicht eingerichtet",
  onYourWifi: "Bereits in deinem WLAN",
  lightsSensorsRemotes: "Lichter, Sensoren und Fernbedienungen",
  start: "Starten",
  newDevices: "Neue Geräte",
  noAdders: "Keine App in diesem Zuhause fügt bisher Geräte hinzu",
  addAnAdder: "Füge eine in „Apps“ hinzu, etwa Zigbee oder ESPHome.",
  nothingCanAdd: "Gerade kann nichts Geräte hinzufügen",
  noAdderRunning: "Keine App, die Geräte hinzufügt, läuft",
  isOff: (app) => `${app} ist aus.`,
  isPaused: (app) => `${app} ist pausiert.`,
  gaveUp: (app, why) => `${app} ${why}.`,
  stoppedUntilRestart: (app) =>
    `${app} läuft nicht. Sie startet wieder, wenn ${productName} neu startet.`,
  turnOnInApps: (names) =>
    names ? `Schalte ${names} in „Apps“ ein.` : "Schalte sie in „Apps“ ein.",
  startAgainInApps: (names) =>
    names ? `Starte ${names} in „Apps“ neu.` : "Starte sie in „Apps“ neu.",
  showsOnceRunning: (count) =>
    count === 1
      ? "Sie erscheint hier, sobald sie läuft."
      : "Sie erscheinen hier, sobald sie laufen.",
  radiosGettingReady: "Wartet, bis die Funkmodule bereit sind.",
  backOnceRunning: (apps, count, afterUpdate) =>
    `${afterUpdate ? "Die Apps starten nach dem Update neu. " : ""}Diese sind wieder da, sobald ${running(apps, count)}.`,
  foundOnceRunning: (apps, count) =>
    `Gefundene Geräte erscheinen, sobald ${running(apps, count)}.`,
  dimmedOnceRunning: (apps, count) =>
    `Die ausgegrauten Optionen sind wieder da, sobald ${running(apps, count)}.`,

  gettingReady: "Wird vorbereitet …",
  left: " verbleibend. ",
  lookingNow: "Suche nach Geräten …",
  looking: "Suche nach Geräten",
  stoppedLooking: "Suche gestoppt",
  timesUp: "Die Zeit ist um",
  couldntStartLooking: "Die Suche konnte nicht starten",
  stopLooking: "Suche stoppen",
  startAgain: "Erneut starten",
  devicesThatJoined: "Beigetretene Geräte",
  canJoin: (app, seconds) =>
    `${devicesOf(app)} können ${minutes(seconds)} lang beitreten. Wenn die Zeit um ist, kannst du erneut starten.`,
  cantJoin: (app, seconds) =>
    `${devicesOf(app)} können gerade nicht beitreten. Starte erneut, um ihnen weitere ${minutes(seconds)} zu geben.`,
  cantJoinNow: (app) =>
    `${app ?? "Die App"} läuft nicht, deshalb können ihre Geräte gerade nicht beitreten.`,
  couldntLetJoin: `${productName} konnte keine Geräte beitreten lassen. Versuch es gleich noch einmal.`,
  lookingDidntStop: "Die Suche wurde nicht gestoppt",
  stillJoining: "Geräte können noch beitreten, bis die Zeit um ist.",
  closeAnyway: "Trotzdem schließen",
  nothingFoundYet:
    "Noch nichts gefunden. Prüfe, ob dein Gerät eingeschaltet und mit deinem WLAN verbunden ist.",
  dontSeeYours:
    "Deins ist nicht dabei? Prüfe, ob es eingeschaltet und mit deinem WLAN verbunden ist.",

  stage: {
    joining: "Tritt bei …",
    settingUp: "Wird eingerichtet …",
    ready: "Bereit",
    joinedAgain: "Erneut beigetreten",
    cantUse: `${productName} kann dieses Gerät nicht verwenden`,
    failed: "Gerät konnte nicht beitreten",
  },
  cantUseKeep: `${productName} kann dieses Gerät nicht verwenden. Behalte es in einem Raum oder entferne es.`,
  resetAndStartAgain: "Setze es zurück und starte dann erneut.",
  newDevice: "Neues Gerät",
  nameFor: (type) => `Name für ${type}`,
  blink: "Blinken",
  blinking: "Blinkt …",
  blinkNamed: (name) => `${name} blinken lassen`,
  didntBlink: (name) => `${name} hat nicht geblinkt`,
  remove: devicePage.menu.remove,
  removeNamed: (name) => `${name} entfernen`,
  showAs: devicePage.menu.showAs,
  showAsOf: (name) => `${name}: anzeigen als`,
  showAsChosen: (name, shownAs) => `${name}: anzeigen als, ${shownAs}`,
  room: devicePage.menu.room,
  newRoom: "Neuer Raum",
  addRoom: placesSettings.addRoom,
  couldntAdd: placesSettings.addFailed,
  couldntStopAdding: (name) =>
    `Das Hinzufügen von ${name} konnte nicht gestoppt werden`,
  notSaved: (name) => `Die Änderungen an ${name} wurden nicht gesichert`,

  addedTo: (category) => `Zu „${category}“ hinzugefügt`,
  nameAndPlace: "Gib ihm einen Namen und wähle seinen Raum.",
  takesSeconds: "Das dauert ein paar Sekunden.",
  appStopped: (app) => `${app} wurde beendet.`,
  appRestarted: (app) => `${app} wurde neu gestartet.`,
  addAgain: "Erneut hinzufügen",
  openApp: (app) => `${app} öffnen`,
  step: (step, of) => `Schritt ${step} von ${of}`,

  cantAddNow: (app) =>
    `${app ?? "Seine App"} läuft nicht und kann es deshalb gerade nicht hinzufügen.`,
  noTimelyAnswer: repair.noTimelyAnswer,
  goneFromNetwork: "Es ist nicht mehr in deinem Netzwerk.",
  appFailed: repair.appFailed,
  ended: {
    adding: {
      time: "Das Hinzufügen wurde nach 3 Minuten beendet. Füge es erneut hinzu, wenn du so weit bist.",
      replaced:
        "Das Hinzufügen wurde auf einem anderen Bildschirm neu gestartet.",
      wrong:
        "Zu viele falsche Antworten. Füge es erneut hinzu, wenn du so weit bist.",
      stopped: (app) =>
        `${app ?? "Seine App"} wurde beendet, deshalb wurde auch das Hinzufügen beendet. Füge es erneut hinzu.`,
    },
    repairing: {
      time: "Die Reparatur wurde nach 3 Minuten beendet. Versuch es erneut, wenn du so weit bist.",
      replaced:
        "Die Reparatur wurde auf einem anderen Bildschirm neu gestartet.",
      wrong:
        "Zu viele falsche Antworten. Versuch es erneut, wenn du so weit bist.",
      stopped: (app) =>
        `${app ?? "Seine App"} wurde beendet, deshalb wurde auch die Reparatur beendet. Versuch es erneut.`,
    },
    removed: "Es wurde entfernt.",
    settled: repair.notNeeded,
  },
  timeUp: repair.timeUp,
  tenSecondsLeft: "Noch 10 Sekunden.",

  setup: {
    welcome: "Willkommen",
    welcomeNamed: (person) => `Willkommen, ${person}`,
    title: "Richte dein Zuhause ein",
    intro: (steps) =>
      `${["Keine", "Ein", "Zwei", "Drei"][steps] ?? number("de", steps)} ${steps === 1 ? "Schritt" : "Schritte"}, in beliebiger Reihenfolge. Lichter, Schalter und Fernbedienungen erscheinen dann hier, Raum für Raum.`,
    finish: "Einrichtung abschließen",
    done: ", erledigt",
    location: "Festlegen, wo dein Zuhause ist",
    locationWhy: "Für das Wetter und Lichter, die dem Tageslicht folgen",
    setLocation: "Standort festlegen",
    change: "Ändern",
    changeLocation: "Ändern, wo dein Zuhause ist",
    coordinates: (latitude, isNorth, longitude, isEast) =>
      `${latitude} ${isNorth ? "N" : "S"}, ${longitude} ${isEast ? "O" : "W"}`,
    rooms: "Deine Räume hinzufügen",
    roomsWhy: "Damit jedes Gerät nach dem Raum benannt wird, in dem es ist",
    addMore: "Weitere hinzufügen",
    addRooms: "Räume hinzufügen",
    addMoreRooms: "Weitere Räume hinzufügen",
    more: (count) => `${number("de", count)} weitere`,
    devices: "Lichter, Schalter und Fernbedienungen hinzufügen",
    devicesHow:
      "Versetze jedes in den Kopplungsmodus, wie es seine Anleitung beschreibt",
  },

  sticksPluggedIn: (count) =>
    count > 1
      ? "Zigbee-Sticks wurden eingesteckt"
      : "Ein Zigbee-Stick wurde eingesteckt",
  offer: {
    found: (app, found) =>
      `${number("de", found)} ${app}-${plural("de", found, { one: "Gerät gefunden", other: "Geräte gefunden" })}`,
    lead: (app, found) =>
      found === 1
        ? `Ein ${app}-Gerät wurde gefunden`
        : `${number("de", found)} ${app}-Geräte wurden gefunden`,
    detailsDidntLoad: (app) => `Die Angaben zu ${app} wurden nicht geladen`,
  },
};
