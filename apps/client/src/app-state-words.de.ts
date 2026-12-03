import { appFailureLimit } from "@meetsanctum/app-sdk";
import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./app-state-words.en";
import { productName } from "./brand";

// What the shell says of an app's state in German.

/** The fixed reasons reported by the core and bundled apps. */
export const waitingReasons = new Map([
  [
    "Waiting for an update that lets it reach your devices",
    "Wartet auf ein Update für den Zugriff auf deine Geräte",
  ],
  [
    "Waiting for its data to come back",
    "Wartet darauf, dass ihre Daten wiederhergestellt sind",
  ],
  [
    "Waiting for its turn to go back",
    "Wartet darauf, dass die Rückkehr zur vorherigen Version an der Reihe ist",
  ],
  [
    "Waiting for its turn to update",
    "Wartet darauf, dass ihr Update an der Reihe ist",
  ],
  ["Waiting for Zigbee2MQTT", "Wartet auf Zigbee2MQTT"],
]);

const failures = {
  crashed: "Sie wurde nach einem Fehler in ihrem Code beendet",
  out_of_memory: "Ihr ist der Arbeitsspeicher ausgegangen",
  hung: "Sie hat nicht mehr reagiert",
  failed_start: "Sie ist nicht gestartet",
};

const needsLine = (needs: string, where: string) =>
  `${needs}, um zu funktionieren. Schalte sie ${where} wieder ein, um die App wieder zu starten.`;

export const failureWindow = plural("de", appFailureLimit.minutes, {
  one: "# Minute",
  other: "# Minuten",
});
const failuresInWindow = `${plural("de", appFailureLimit.failures, { one: "# Fehler", other: "# Fehlern" })} in ${failureWindow}`;
export const stoppedAfterFailures = `nach ${failuresInWindow} gestoppt`;

export const de: Words<typeof en> = {
  briefs: {
    updating: "Wird aktualisiert",
    goingBack: "Kehrt zur vorherigen Version zurück",
    restarting: "Wird neu gestartet",
    starting: "Startet",
    adding: "Wird hinzugefügt",
    waiting: "Wartet",
    paused: "Pausiert",
    notRunning: "Läuft nicht",
    running: "Läuft",
    off: "Aus",
  },
  restartQueued: "Neustart steht an",
  updateQueued: (version) => `Update auf ${version} steht an`,
  afterUpdate: "Nach dem Update",
  toVersion: (version) => `Auf ${version}`,
  version: (version) => `Version ${version}`,
  notStoppedCleanly: `Sie wurde nicht sauber beendet und startet wieder, wenn ${productName} neu startet`,
  givenUp: (failure) =>
    `Nach ${failuresInWindow} gestoppt. Zuletzt: ${failure}.`,
  givenUpInline: `wurde ${stoppedAfterFailures}`,
  needs: (permission) => `Braucht „${permission}“`,
  needsOff: "Braucht eine Berechtigung, die ausgeschaltet ist",
  restartedTimes: {
    second: `Zum zweiten Mal in ${failureWindow}`,
    third: `Zum dritten Mal in ${failureWindow}`,
    fourth: `Zum vierten Mal in ${failureWindow}`,
  },
  waitingForProduct: `Wartet auf ${productName}`,
  wentBack: (version, from) => `Von ${from} zu ${version} zurückgekehrt`,
  wasntReady: (from, version) =>
    `Version ${from} war nicht bereit, daher läuft wieder ${version}`,
  didntStart: (from, version) =>
    `Version ${from} ist nicht gestartet, daher läuft wieder ${version}`,
  failures,
  failuresInline: failures,
  notice: {
    updateWaits: (app, version) =>
      `${app} wartet darauf, auf ${version} aktualisiert zu werden`,
    restartWaits: (app) => `${app} wartet auf den Neustart`,
    restartsAfterUpdate: (app) => `${app} wird nach dem Update neu gestartet`,
    updatingTo: (app, version) => `${app} wird auf ${version} aktualisiert`,
    devicesBack: (app) =>
      `Deine ${app}-Geräte sind wieder da, sobald das erledigt ist.`,
    startsOnceDone: "Sie startet von selbst, sobald das erledigt ist.",
    goingBackTo: (app, version) => `${app} kehrt zu ${version} zurück`,
    startsOnceDataIsBack:
      "Sie startet von selbst, sobald ihre Daten wieder da sind.",
    staysOn: (version) =>
      `Sie bleibt auf ${version}, bis eine neuere Version erscheint.`,
    triesAgain: "Sie versucht es später erneut.",
    notTriedAgain: "Sie wird erst mit einer neueren Version erneut versucht.",
    off: (app) => `${app} ist ausgeschaltet`,
    notRunning: (app) => `${app} läuft nicht`,
    notStoppedCleanly: `Sie wurde nicht sauber beendet und startet erst wieder, wenn ${productName} neu startet.`,
    givenUp: (failure) =>
      `Sie wurde ${stoppedAfterFailures}. Zuletzt: ${failure}.`,
    paused: (app) => `${app} ist pausiert`,
    needsBelow: (permission) =>
      needsLine(`Sie braucht „${permission}“`, "unten"),
    needsInSettings: (permission) =>
      needsLine(`Sie braucht „${permission}“`, "in ihren Einstellungen"),
    needsOffBelow: needsLine(
      "Sie braucht eine ausgeschaltete Berechtigung",
      "unten",
    ),
    needsOffInSettings: needsLine(
      "Sie braucht eine ausgeschaltete Berechtigung",
      "in ihren Einstellungen",
    ),
    waitingForProduct: (app) => `${app} wartet auf ${productName}`,
    waiting: (app, waiting) => {
      const what = /^wartet (.+)$/is.exec(`${waiting}`)?.[1];
      return what === undefined
        ? `${app} wartet: ${waiting}`
        : `${app} wartet ${what}`;
    },
    startsOnceItCan: "Sie startet von selbst, sobald sie kann.",
    adding: (app) => `${app} wird hinzugefügt`,
    opensHere: "Sie öffnet sich hier, sobald sie läuft.",
    restarting: (app) => `${app} wird neu gestartet`,
    starting: (app) => `${app} startet`,
    restartsAfter: (failure) => `${failure}, und sie startet von selbst neu.`,
    startsAgain: "Sie startet von selbst neu.",
    openSystem: "System öffnen",
    openSettings: "Einstellungen öffnen",
  },
  turnOn: "Einschalten",
  turnOnApp: (app) => `${app} einschalten`,
  turnOnAgain: (app) => `Erneut versuchen, ${app} einzuschalten`,
  restart: "Neu starten",
  restartApp: (app) => `${app} neu starten`,
  restartAgain: (app) => `Erneut versuchen, ${app} neu zu starten`,
  section: (title, kind) =>
    `${kind === "tiles" ? "Kacheln" : "Tasten"} „${title}“`,
  goes: {
    cards: (count) =>
      plural("de", count, {
        one: "Ihre Karte verschwindet von „Zuhause“",
        other: "Ihre # Karten verschwinden von „Zuhause“",
      }),
    section: (section) => `Ihre ${section} verschwinden aus allen Räumen`,
    devices: (count) =>
      plural("de", count, {
        one: "Ihr Gerät geht offline, und Fernbedienungen und Automationen können es nicht nutzen",
        other:
          "Ihre # Geräte gehen offline, und Fernbedienungen und Automationen können sie nicht nutzen",
      }),
    nothing: "Sie läuft nicht mehr",
  },
  goesAfter: {
    cards: (count) =>
      plural("de", count, {
        one: "ihre Karte verschwindet von „Zuhause“",
        other: "ihre # Karten verschwinden von „Zuhause“",
      }),
    section: (section) => `ihre ${section} verschwinden aus allen Räumen`,
    devices: (count) =>
      plural("de", count, {
        one: "ihr Gerät geht offline, und Fernbedienungen und Automationen können es nicht nutzen",
        other:
          "ihre # Geräte gehen offline, und Fernbedienungen und Automationen können sie nicht nutzen",
      }),
  },
  gone: {
    cards: (count) =>
      plural("de", count, {
        one: "Ihre Karte ist nicht auf „Zuhause“",
        other: "Ihre # Karten sind nicht auf „Zuhause“",
      }),
    section: (section) => `Ihre ${section} sind in keinem Raum`,
    devices: (count) =>
      plural("de", count, {
        one: "Ihr Gerät ist offline",
        other: "Ihre # Geräte sind offline",
      }),
    nothing: "Sie läuft nicht",
  },
  goneAfter: {
    cards: (count) =>
      plural("de", count, {
        one: "ihre Karte ist nicht auf „Zuhause“",
        other: "ihre # Karten sind nicht auf „Zuhause“",
      }),
    section: (section) => `ihre ${section} sind in keinem Raum`,
    devices: (count) =>
      plural("de", count, {
        one: "ihr Gerät ist offline",
        other: "ihre # Geräte sind offline",
      }),
  },
  and: (parts, part) => `${parts}, und ${part}`,
  turningOff: (goes) =>
    `${goes}, bis du sie wieder einschaltest. Ihre Daten bleiben erhalten.`,
  isOff: (gone) =>
    `${gone}. Ihre Daten bleiben erhalten, sodass beim Einschalten alles zurückkommt.`,
  isOffWithoutMemory: (gone) =>
    `${gone}, und sie belegt keinen Arbeitsspeicher. Ihre Daten bleiben erhalten, sodass beim Einschalten alles zurückkommt.`,
  needed: (permission) => `„${permission}“`,
  versionWaits: (app, version) => `${app} ${version} wartet`,
  needsMemory: (megabytes) =>
    `Sie braucht ${number("de", megabytes)} MB mehr Arbeitsspeicher. Schalte eine App aus, die du nicht nutzt, um Platz zu schaffen.`,
  cantRun: (app) => `${app} kann auf diesem ${productName} nicht laufen`,
  allowSoItRuns: (version, needs) =>
    `Erlaube ${version}, damit sie laufen kann. Sie braucht ${needs}.`,
  allowToStart: (version, needs) =>
    `Erlaube ${version}, um sie wieder zu starten. Sie braucht ${needs}.`,
  staysUntilAllowed: (needs, app, version) =>
    `Sie braucht ${needs}. ${app} bleibt auf ${version}, bis jemand die neue Version erlaubt.`,
  waitsForMemory: (version, megabytes) =>
    `${version} wartet: Sie braucht ${number("de", megabytes)} MB mehr Arbeitsspeicher`,
  cantRunAllow: (version) =>
    `Kann auf diesem ${productName} nicht laufen: Erlaube ${version}, um sie wieder zu starten`,
  waitsFor: (version, needs) => `${version} wartet: Sie braucht ${needs}`,
  review: "Prüfen",
  startVersion: (app, version) => `${app} ${version} starten?`,
  updateTo: (app, version) => `${app} auf ${version} aktualisieren?`,
  needsToWork: (count) =>
    plural("de", count, {
      one: "Sie braucht diese Berechtigung:",
      other: "Sie braucht diese Berechtigungen:",
    }),
  alsoNeedsToWork: (count) =>
    plural("de", count, {
      one: "Die neue Version braucht außerdem diese Berechtigung:",
      other: "Die neue Version braucht außerdem diese Berechtigungen:",
    }),
  pausesLater: (_count, app) =>
    `Wenn du sie später ausschaltest, wird ${app} pausiert.`,
  staysAndPausesLater: (_count, app) =>
    `Alles, was sie jetzt darf, bleibt, wie es ist. Wenn du sie später ausschaltest, wird ${app} pausiert.`,
  changedMeanwhile:
    "Das hat sich inzwischen geändert, etwa weil es auf einem anderen Gerät erlaubt wurde. Schließe dies und sieh noch einmal nach.",
  notAllowed: (app) => `Das Update von ${app} wurde nicht erlaubt`,
  notNow: "Nicht jetzt",
  allow: "Erlauben",
  updatingCount: (at, total) =>
    `Aktualisierung ${number("de", at)} von ${number("de", total)}`,
  finishingTitle: "Update wird abgeschlossen",
  finishingLine:
    "Apps starten nacheinander neu, zuerst die, die deine Geräte steuern.",
  apps: "Apps",
  homeStatus: "Status des Zuhauses",
  appsUpdating: (at, total) =>
    `Apps, Aktualisierung ${number("de", at)} von ${number("de", total)}`,
};
