import { number, type Words } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";
import type { en } from "./device-words.en";

// What the activity log says of devices in German.

const of = (device: string | undefined, text: string) =>
  device === undefined ? text : `${device}: ${text}`;

const failed = (action: string) => (how: string, device?: string) =>
  of(
    device,
    how === "noAnswer"
      ? `${action} fehlgeschlagen, keine Antwort`
      : how === "refused"
        ? `${action} nicht möglich`
        : `${action} fehlgeschlagen`,
  );

// A thermostat's modes, as its mode control names them.
const modeNames = { heat: "Heizen", cool: "Kühlen", auto: "Auto" } as const;

const percent = (value: number) =>
  number("de", value, { style: "unit", unit: "percent" });
const times = (count: number) =>
  count > 1 ? `, ${number("de", count)}-mal` : "";
const seconds = (ms: number) =>
  `${number("de", ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;

export const de: Words<typeof en> = {
  aDevice: "Ein Gerät",
  aMotionSensor: "Ein Bewegungssensor",

  look: {
    percent,
    warmWhite: "Warmweiß",
    coolWhite: "Kaltweiß",
    white: "Weiß",
    colour: "Farbe",
  },
  turnedOn: (device) => of(device, "Eingeschaltet"),
  turnedOff: (device) => of(device, "Ausgeschaltet"),
  turnedOnAt: (look, device) => of(device, `Eingeschaltet mit ${look}`),
  setTo: (look, device) => of(device, `Eingestellt auf ${look}`),
  heatsTo: (target, device) => of(device, `Eingeschaltet, heizt auf ${target}`),
  heatsAt: (target, device) =>
    of(device, `Auf Heizen gestellt, heizt auf ${target}`),
  coolsAt: (target, device) =>
    of(device, `Auf Kühlen gestellt, kühlt auf ${target}`),
  keeps: (range, device) => of(device, `Eingestellt, hält ${range}`),
  autoAt: (target, device) => of(device, `Auf Auto bei ${target} gestellt`),
  setToMode: (mode, device) => of(device, `Auf ${modeNames[mode]} gestellt`),
  changed: (device) => of(device, "Geändert"),
  brightenedWhileHeld: (device) =>
    of(device, "Beim Gedrückthalten heller gestellt"),
  dimmedWhileHeld: (device) => of(device, "Beim Gedrückthalten gedimmt"),
  stopped: (device) => of(device, "Angehalten"),
  mutedMicrophones: (device) => of(device, "Mikrofone stummgeschaltet"),
  unmutedMicrophones: (device) => of(device, "Mikrofone eingeschaltet"),
  adjusted: (count, device) =>
    of(device, `${number("de", count)}-mal angepasst`),
  adjustedFrom: (count, from, to, device) =>
    of(
      device,
      `${number("de", count)}-mal angepasst, von ${percent(from)} auf ${percent(to)}`,
    ),
  sentAgain: "Erneut gesendet",
  didnt: {
    turnOn: failed("Einschalten"),
    turnOff: failed("Ausschalten"),
    change: failed("Ändern"),
    brighten: failed("Heller stellen"),
    dim: failed("Dimmen"),
    stop: failed("Anhalten"),
    setTo: (target, how, device) =>
      failed(`Einstellen auf ${target}`)(how, device),
    heatTo: (target, how, device) =>
      failed(`Heizen auf ${target}`)(how, device),
    coolTo: (target, how, device) =>
      failed(`Kühlen auf ${target}`)(how, device),
    keep: (range, how, device) => failed(`Halten von ${range}`)(how, device),
    autoAt: (target, how, device) =>
      failed(`Umstellen auf Auto bei ${target}`)(how, device),
    switchTo: (mode, how, device) =>
      failed(`Umstellen auf ${modeNames[mode]}`)(how, device),
    mute: failed("Stummschalten der Mikrofone"),
    unmute: failed("Einschalten der Mikrofone"),
    motionSettings: failed("Ändern der Bewegungseinstellungen"),
    sensitivity: (level, how, device) =>
      failed(`Einstellen der Empfindlichkeit auf ${level}`)(how, device),
    clearAfter: failed("Ändern von „Keine Bewegung melden nach“"),
    startBlinking: failed("Einschalten von „Bei Bewegung blinken“"),
    stopBlinking: failed("Ausschalten von „Bei Bewegung blinken“"),
  },
  motion: {
    settingsChanged: (device) => of(device, "Bewegungseinstellungen geändert"),
    sensitivity: (level, device) =>
      of(device, `Empfindlichkeit auf ${level} gestellt`),
    clearAfter: (after, device) =>
      of(device, `Meldet keine Bewegung nach ${after}`),
    blinks: (device) => of(device, "Blinkt bei Bewegung"),
    noLongerBlinks: (device) => of(device, "Blinkt nicht mehr bei Bewegung"),
  },

  pressed: (press, count) => `${press}${times(count)}`,
  pressedOn: (press, count, remote) =>
    `${remote ?? "Eine Fernbedienung"}: ${press}${times(count)}`,
  said: (text, device) => of(device, `„${text}“ durchgesagt`),
  couldntSay: (text, device) =>
    of(device, `„${text}“ konnte nicht durchgesagt werden`),
  request: {
    notUnderstood: (device) => of(device, "Etwas Unverständliches gehört"),
    answered: (device) => of(device, "Eine Anfrage beantwortet"),
    stoppedForNewer: (device) =>
      of(device, "Eine Anfrage für eine neuere abgebrochen"),
    couldntAnswer: (device) =>
      of(device, "Eine Anfrage konnte nicht beantwortet werden"),
    declined: (device) => of(device, "Eine Sprachanfrage abgelehnt"),
    listened: (ms) => `${seconds(ms)} zugehört`,
    answeredAfter: (ms) => `nach ${seconds(ms)} geantwortet`,
    answeredIn: (ms) => `in ${seconds(ms)} geantwortet`,
    played: (ms) => `${seconds(ms)} abgespielt`,
  },
  declinedWhy: {
    assistantOff: "Der Assistent ist ausgeschaltet",
    noSentences: "Der Assistent versteht die Sprache des Zuhauses noch nicht",
    noSpeechToText: "Die Spracherkennung ist noch nicht bereit",
    limited: "In der letzten Minute kamen zu viele Anfragen",
    other: "Zuhören war gerade nicht möglich",
  },

  wentOffline: (device) => of(device, "Offline gegangen"),
  stoppedAnswering: "Es antwortet nicht mehr",
  backOnline: (device) => of(device, "Wieder online"),
  answersAgain: "Es antwortet wieder",
  finished: (device) => of(device, "Fertig"),
  ranFor: (minutes) =>
    minutes < 60
      ? `Lief ${minutes} Min.`
      : `Lief ${Math.floor(minutes / 60)} Std.${minutes % 60 ? ` ${minutes % 60} Min.` : ""}`,
  left: (network, device) =>
    of(
      device,
      network ? `${network}-Netzwerk verlassen` : "Sein Netzwerk verlassen",
    ),
  leftWhy: "Sein Netzwerk kennt es nicht mehr, wie nach einem Zurücksetzen",
  wentQuiet: (device) => of(device, "Meldet sich nicht mehr"),
  notHeardFrom: "Keine Meldung mehr",
  notHeardFromAt: (battery) =>
    `Keine Meldung mehr, zuletzt bei ${percent(battery)}`,
  lowBattery: (device) => of(device, "Batterie schwach"),
  replaceSoon: "Bald ersetzen",
  replaceSoonAt: (battery) => `${percent(battery)}: bald ersetzen`,
  newBattery: (device) => of(device, "Neue Batterie"),
  newBatteryFrom: (battery, was) => `${battery} %, vorher ${was} %`,
  joined: (device) => of(device, "Beigetreten"),

  movedTo: (room, device) =>
    of(
      device,
      room ? `Nach ${room} verschoben` : "In einen anderen Raum verschoben",
    ),
  takenOut: (device) => of(device, "Aus seinem Raum genommen"),
  shownAs: (noun, device) =>
    of(device, noun ? `Als ${noun} angezeigt` : "Als anderer Typ angezeigt"),
  inRoomSummaries: (included, device) =>
    of(
      device,
      included
        ? "In Raumübersichten einbezogen"
        : "Aus Raumübersichten genommen",
    ),
  renamed: (name) => (name ? `In ${name} umbenannt` : "Umbenannt"),
  cycleSettings: (device) => of(device, "Läuft und fertig geändert"),
  removed: (device) => of(device, "Entfernt"),
  couldntRemove: (device) => of(device, "Konnte nicht entfernt werden"),
  hasProblem: (device) => of(device, "Hat ein Problem"),
  repaired: (device) => of(device, "Repariert"),
  couldntRepair: (device) => of(device, "Konnte nicht repariert werden"),
  added: (device) => of(device, "Hinzugefügt"),
  couldntAdd: (device) => of(device, "Konnte nicht hinzugefügt werden"),
  addedTo: (dashboard, device) =>
    of(device, `Zu ${dashboard ?? "Zuhause"} hinzugefügt`),
  removedFrom: (dashboard, device) =>
    of(device, `Aus ${dashboard ?? "Zuhause"} entfernt`),
  checkedFirmware: (device) => of(device, "Nach neuer Firmware gesucht"),
  firmwareStarted: (device) => of(device, "Firmware-Update gestartet"),
  firmwareCouldntStart: (device) =>
    of(device, "Firmware-Update konnte nicht starten"),
  firmwareStopped: (device) => of(device, "Firmware-Update angehalten"),
  checkedConnection: (device) => of(device, "Verbindung geprüft"),
  checkedNoAnswer: (device) => of(device, "Verbindung geprüft: keine Antwort"),
  couldntBlink: (device) => of(device, "Konnte nicht blinken"),
  historyKept: (device) => of(device, "Verlauf wird wieder gespeichert"),
  historyNotKept: (device) => of(device, "Verlauf wird nicht mehr gespeichert"),

  last: {
    pressAt: (press, at) => `${press} um ${at}`,
    did: (who, done, at) => `${who}: ${done} um ${at}`,
    switchedOn: (at) => `Um ${at} außerhalb von ${productName} eingeschaltet`,
    switchedOff: (at) => `Um ${at} außerhalb von ${productName} ausgeschaltet`,
    adjusted: (who, at) => `${who} hat es um ${at} angepasst`,
    turnedOn: (who, at) => `${who} hat es um ${at} eingeschaltet`,
    turnedOff: (who, at) => `${who} hat es um ${at} ausgeschaltet`,
    setTo: (who, value, at) =>
      `${who} hat es um ${at} auf ${percent(value)} gestellt`,
    changed: (who, at) => `${who} hat es um ${at} geändert`,
  },
};
