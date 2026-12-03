import { number, type Words } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";
import type { en } from "./log-words.en";

// What the activity log says in German around its entries.

const line = (alone: boolean | undefined, start: string, inside: string) =>
  alone ? start : inside;

export const de: Words<typeof en> = {
  kinds: {
    all: "Alle",
    devices: "Geräte",
    automations: "Automationen",
    setup: "Einrichtung",
    system: "System",
  },
  show: "Anzeigen",
  oneDevice: "Ein Gerät",
  showWholeHome: "Das ganze Zuhause anzeigen",
  today: "Heute",
  yesterday: "Gestern",
  didntLoad: "Die Aktivität wurde nicht geladen",
  nothingYet: "Noch nichts da",
  whatShows:
    "Was Personen, Automationen und Geräte tun, erscheint hier: ein eingeschaltetes Licht, ein Druck auf eine Fernbedienung, ein neuer Raum.",
  end: {
    year: "Das ist das letzte Jahr.",
    all: "Das sind die letzten 30 Tage der Geräte und Automationen und das letzte Jahr der Einrichtung und des Systems.",
    kind: "Das sind die letzten 30 Tage. Einrichtung und System reichen ein Jahr zurück: Wähle Einrichtung oder System, um sie zu sehen.",
  },
  hideWhatItDid: "Ausblenden, was sie bewirkt hat",
  showWhatItDid: (count) =>
    `Anzeigen, was sie bewirkt hat (${number("de", count)})`,
  loading: "Aktivität wird geladen",
  olderDidntLoad: "Ältere Aktivität wurde nicht geladen",
  loadingOlder: "Ältere Aktivität wird geladen",
  showOlder: "Ältere anzeigen",
  lastPress: "Letzter Druck",
  lastChange: "Letzte Änderung",
  notPressed: "In letzter Zeit nicht gedrückt",
  notChanged: "In letzter Zeit nicht geändert",
  itsDidntLoad: "Seine Aktivität wurde nicht geladen",
  showAll: "Alles in Aktivität anzeigen",

  who: {
    someoneWhoLeft: "Jemand, der nicht mehr da ist",
    sharedDevice: "Ein geteiltes Gerät",
    smartSpeaker: "Ein smarter Lautsprecher",
    automation: "Eine Automation",
    app: "Eine App",
    agent: "Ein KI-Agent",
    remote: "Eine Fernbedienung",
    press: (remote, press) => `${remote}, ${press}`,
    outside: `Außerhalb von ${productName}, am Gerät oder seinem Schalter`,
    someone: "Jemand",
  },
  addedBy: {
    person: (name) =>
      `hinzugefügt von ${name ?? "jemandem, der nicht mehr da ist"}`,
    client: (name) => `hinzugefügt von ${name ?? "einem geteilten Gerät"}`,
    speaker: (name) =>
      `hinzugefügt von ${name ?? "einem smarten Lautsprecher"}`,
  },
  askedBy: {
    person: (name) =>
      `im Auftrag von ${name ?? "jemandem, der nicht mehr da ist"}`,
    client: (name) => `gefragt über ${name ?? "ein geteiltes Gerät"}`,
    speaker: (name) => `gefragt über ${name ?? "einen smarten Lautsprecher"}`,
  },
  through: (automation) => `über ${automation ?? "eine Automation"}`,
  with: (app) => `mit ${app}`,

  trigger: {
    at: (time, alone) => line(alone, `Um ${time}`, `um ${time}`),
    sunrise: {
      at: (alone) => line(alone, "Bei Sonnenaufgang", "bei Sonnenaufgang"),
      before: (duration) => `${duration} vor Sonnenaufgang`,
      after: (duration) => `${duration} nach Sonnenaufgang`,
    },
    sunset: {
      at: (alone) => line(alone, "Bei Sonnenuntergang", "bei Sonnenuntergang"),
      before: (duration) => `${duration} vor Sonnenuntergang`,
      after: (duration) => `${duration} nach Sonnenuntergang`,
    },
    byHand: (alone) => line(alone, "Von Hand gestartet", "von Hand gestartet"),
    press: (alone) =>
      line(alone, "Bei einem Tastendruck", "bei einem Tastendruck"),
    motionIn: (place, alone) =>
      line(alone, `Bewegung in ${place}`, `Bewegung in ${place}`),
    motion: (alone) => line(alone, "Nach Bewegung", "nach Bewegung"),
    noMotionInFor: (place, duration) =>
      `${duration} keine Bewegung in ${place}`,
    noMotionFor: (duration) => `${duration} keine Bewegung`,
    noMotionIn: (place, alone) =>
      line(
        alone,
        `Nachdem in ${place} keine Bewegung mehr war`,
        `nachdem in ${place} keine Bewegung mehr war`,
      ),
    noMotion: (alone) =>
      line(
        alone,
        "Nachdem keine Bewegung mehr war",
        "nachdem keine Bewegung mehr war",
      ),
    opened: (sensor, alone) =>
      line(
        alone,
        `Nachdem ${sensor ?? "ein Kontaktsensor"} geöffnet wurde`,
        `nachdem ${sensor ?? "ein Kontaktsensor"} geöffnet wurde`,
      ),
    closed: (sensor, alone) =>
      line(
        alone,
        `Nachdem ${sensor ?? "ein Kontaktsensor"} geschlossen wurde`,
        `nachdem ${sensor ?? "ein Kontaktsensor"} geschlossen wurde`,
      ),
    change: (alone) =>
      line(alone, "Nach einer Änderung", "nach einer Änderung"),
  },

  caused: {
    captured: "Gehört, während ein Druck gewählt wurde, darum ohne Wirkung",
    nothingSet: "Dafür ist nichts eingerichtet",
    didNothing: "Ohne Wirkung",
    ranMore: (automation, more) =>
      `${automation ?? "Eine Automation"} und ${number("de", more)} weitere ausgeführt`,
    changed: (what) => `${what} geändert`,
    alsoChanged: (what) => `${what} geändert`,
    appsChanged: (apps, what, count) =>
      `${apps} ${count === 1 ? "hat" : "haben"} ${what} geändert`,
    appsDidIt: (apps) => `Von ${apps} erledigt`,
    aDevice: "ein Gerät",
    devices: (count) => `${number("de", count)} Geräte`,
    didntAnswer: (count) =>
      count === 1
        ? "1 hat nicht geantwortet"
        : `${number("de", count)} haben nicht geantwortet`,
  },

  run: {
    didntFinish: (automation) =>
      `${automation ?? "Eine Automation"} wurde nicht beendet`,
    stoppedWhileItRan: `${productName} wurde während der Ausführung beendet`,
    didntWork: (automation) =>
      `${automation ?? "Eine Automation"} hat nicht funktioniert`,
    someDidntWork: (automation) =>
      `Ein Teil von ${automation ?? "einer Automation"} hat nicht funktioniert`,
    wasStopped: (automation) =>
      `${automation ?? "Eine Automation"} wurde angehalten`,
    ran: (automation) => `${automation ?? "Eine Automation"} ausgeführt`,
  },

  actionDidntWork: (action, device) =>
    device
      ? `${device}: ${action} hat nicht funktioniert`
      : `${action} hat nicht funktioniert`,
  done: (done, count, device) =>
    `${device ? `${device}: ${done}` : done}${count > 1 ? `, ${number("de", count)}-mal` : ""}`,
};
