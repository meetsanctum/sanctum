import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import type { en } from "./settings-words.en";

// What Settings says in German on its first page and its general pages.

const rooms = (count: number) =>
  plural("de", count, { one: "# Raum", other: "# Räume" });
const floors = (count: number) =>
  plural("de", count, { one: "# Etage", other: "# Etagen" });
const n = (value: number) => number("de", value);

export const de: Words<typeof en> = {
  units: { celsius: "Celsius", fahrenheit: "Fahrenheit" },
  apps: (count) => plural("de", count, { one: "# App", other: "# Apps" }),
  devices: (count) =>
    plural("de", count, { one: "# Gerät", other: "# Geräte" }),
  overview: {
    noRooms: "Noch keine Räume",
    rooms,
    floors,
    roomsOnFloors: (roomCount, floorCount) =>
      `${rooms(roomCount)} auf ${floors(floorCount)}`,
    noneYet: "Noch keine",
    nothingToDo: "Nichts zu tun",
    activity: "Wer was zu Hause gemacht hat",
    updatesWaiting: (count) =>
      plural("de", count, {
        one: "# Update wartet",
        other: "# Updates warten",
      }),
    agents: (count) =>
      plural("de", count, { one: "# Agent", other: "# Agenten" }),
    noneInUse: "Keines in Verwendung",
    thisDevice: "Dieses Gerät",
    thisDeviceAndOthers: (others) =>
      plural("de", others, {
        one: "Dieses Gerät und # weiteres",
        other: "Dieses Gerät und # weitere",
      }),
  },
  attention: {
    title: "Erfordert Aufmerksamkeit",
    checking: "Verbindung wird geprüft …",
    savingRoom: "Raum wird gesichert …",
    turningOn: "Wird eingeschaltet …",
    connected: (seconds) =>
      `Verbunden, Antwort nach ${plural("de", seconds, {
        one: "# Sekunde",
        other: "# Sekunden",
      })}`,
    didntAnswer: (device) => `${device} hat nicht geantwortet.`,
    isConnected: (device) => `${device} ist verbunden.`,
    notChecked: (device) => `Die Verbindung von ${device} wurde nicht geprüft`,
    movedTo: (room) => `In ${room} verschoben`,
    movedElsewhere: "In einen anderen Raum verschoben",
    inRoomNow: (device, room) => `${device} ist jetzt in ${room}.`,
    inAnotherRoomNow: (device) => `${device} ist jetzt in einem anderen Raum.`,
    notMoved: (device) => `${device} wurde nicht verschoben`,
    repaired: "Repariert",
    isRepaired: (device) => `${device} ist repariert.`,
    isRemoved: (device) => `${device} ist entfernt.`,
    turnedOn: "Eingeschaltet",
    isOnNow: (device) => `${device} ist eingeschaltet.`,
    notTurnedOn: (device) => `${device} wurde nicht eingeschaltet`,
    openSystem: "System öffnen",
    openSystemToRestart: `System öffnen, um ${productName} neu zu starten`,
    openSettings: "Einstellungen öffnen",
    openSettingsOf: (app) => `Einstellungen von ${app} öffnen`,
    remove: "Entfernen",
    removeDevice: (device) => `${device} entfernen`,
    repair: "Reparieren",
    repairDevice: (device) => `${device} reparieren`,
    checkConnection: "Verbindung prüfen",
    checkAgain: "Erneut prüfen",
    checkDevice: (device) => `Verbindung von ${device} prüfen`,
    chooseRoom: "Raum wählen",
    turnOn: "Einschalten",
    turnOnDevice: (device) => `${device} einschalten`,
  },
  household: {
    name: "Name",
    latitude: "Breitengrad",
    longitude: "Längengrad",
    elevation: "Höhe",
    dropsElevation:
      "Die Höhe gehört zu Breiten- und Längengrad: Ohne sie wird sie nicht gesichert.",
    timeZone: "Zeitzone",
    forExample: (zone) => `Zum Beispiel ${zone}`,
    needsTimeZone:
      "Gib auch die Zeitzone an: Wetter und Natürliches Licht brauchen sie zusammen mit Breiten- und Längengrad.",
    where:
      "Wetter und Natürliches Licht richten sich danach, wo das Zuhause ist. Die Höhe in Metern über dem Meeresspiegel ist optional: Sie macht Sonnenauf- und -untergang ein paar Minuten genauer. Lass Breiten- und Längengrad leer, um sie für euch zu behalten: Die Zeitzone stellt trotzdem die Uhr des Zuhauses.",
    temperatureUnit: "Temperatureinheit",
    temperatureUnitHint:
      "Wie das Zuhause Temperaturen zeigt: in Räumen, bei Sensoren und in Wetter.",
    currency: "Währung",
    currencyHint: "Worin das Zuhause Geld rechnet, etwa was Energie kostet.",
    hours: "24-Stunden-Format",
    hoursHint:
      "Wie das Zuhause Uhrzeiten schreibt, als 14:30 oder 2:30 PM: auf jedem Bildschirm und Gerät.",
    language: "Sprache",
    speaks: `Bildschirme und smarte Lautsprecher nutzen sie, ebenso die Namen, die ${productName} Geräten gibt. Smarte Lautsprecher brauchen ein paar Minuten, um eine neue Sprache zu lernen.`,
    speaksEnglish: (language) =>
      `Bildschirme nutzen sie, ebenso die Namen, die ${productName} Geräten gibt. Smarte Lautsprecher sprechen Englisch, da ${language} für die Sprachausgabe nicht verfügbar ist.`,
    save: "Sichern",
    saved: "Gesichert.",
    notSaved: "Die Änderungen wurden nicht gesichert",
    unknownPlace: `${productName} kennt diesen Ort nicht. Prüfe die Zahlen und die Zeitzone.`,
    suggest: "Aus diesem Netzwerk vorschlagen",
    suggestAbout:
      "Der Vorschlag fragt ipify.org und GeoJS, wo die Internetadresse dieses Netzwerks liegt, und Open-Meteo, wie hoch dieser Ort ist. Gesichert wird erst, wenn du sicherst.",
    foundNear: (place) =>
      `In der Nähe von ${place}. Prüfe es und sichere dann.`,
    found: "Gefunden. Prüfe es und sichere dann.",
    notFound: "Der Ort des Zuhauses wurde nicht gefunden",
    notFoundReason:
      "Die Ortungsdienste haben nicht geantwortet. Gib den Ort selbst ein oder versuche es erneut.",
  },
  addApps: {
    title: "Apps hinzufügen",
    removed: (on, keptUntil) =>
      `Am ${on} entfernt. Ihre Daten werden bis zum ${keptUntil} aufbewahrt.`,
    add: "Hinzufügen",
    addApp: (app) => `${app} hinzufügen`,
  },
  preferences: {
    title: "Optionen",
    notChanged: (setting) => `${setting} wurde nicht geändert`,
    multipleBetween: (step, minimum, maximum) =>
      `Verwende ein Vielfaches von ${n(step)} von ${n(minimum)} bis ${n(maximum)}.`,
    multipleAtLeast: (step, minimum) =>
      `Verwende ein Vielfaches von ${n(step)}, das mindestens ${n(minimum)} ist.`,
    multipleAtMost: (step, maximum) =>
      `Verwende ein Vielfaches von ${n(step)}, das höchstens ${n(maximum)} ist.`,
    multiple: (step) => `Verwende ein Vielfaches von ${n(step)}.`,
    between: (minimum, maximum) =>
      `Verwende eine Zahl von ${n(minimum)} bis ${n(maximum)}.`,
    atLeast: (minimum) => `Verwende ${n(minimum)} oder mehr.`,
    atMost: (maximum) => `Verwende ${n(maximum)} oder weniger.`,
    cantUse: (app, value) =>
      `${app} kann ${
        typeof value === "string"
          ? `„${value}“`
          : typeof value === "number"
            ? n(value)
            : String(value)
      } nicht verwenden. Versuche einen anderen Wert.`,
    cantUseThat: (app) =>
      `${app} kann das nicht verwenden. Versuche einen anderen Wert.`,
  },
};
