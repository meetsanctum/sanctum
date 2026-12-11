import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import type { en } from "./device-page-words.en";

// What a device's pages say in German.

// Its network, by its app's name, if known, as what is left ("das
// Zigbee-Netzwerk") and as what it is paired with ("dem Zigbee-Netzwerk").
const network = (app: string | null) =>
  app === null ? "sein Netzwerk" : `das ${app}-Netzwerk`;
const withNetwork = (app: string | null) =>
  app === null ? "seinem Netzwerk" : `dem ${app}-Netzwerk`;

export const de: Words<typeof en> = {
  noRoom: "Kein Raum",
  offline: "Offline",
  subtitle: (room, status) => `${room} · ${status}`,
  sharedWith: (status, others) =>
    others.length === 1
      ? `${status} mit ${others[0]}`
      : `${status} mit ${others.length} weiteren`,
  offlineSeen: (seen) => `Offline · ${seen}`,
  updatedJustNow: "Gerade eben aktualisiert",
  updatedMinutesAgo: (minutes) =>
    plural("de", minutes, {
      one: "Vor # Minute aktualisiert",
      other: "Vor # Minuten aktualisiert",
    }),
  updatedHoursAgo: (hours) =>
    plural("de", hours, {
      one: "Vor einer Stunde aktualisiert",
      other: "Vor # Stunden aktualisiert",
    }),
  updatedOn: (day) => `Am ${day} aktualisiert`,
  pages: {
    thermostat: "Thermostat",
    playing: "Wiedergabe",
    remote: "Fernbedienung",
    motion: "Bewegung",
    readings: "Messwerte",
    fromApps: "Aus Apps",
    fromApp: (title, app) => `${title}, aus ${app}`,
    settings: "Einstellungen",
  },
  onHome: (home) => `Auf ${home}`,
  addTo: (home) => `Zu ${home} hinzufügen`,
  removeFrom: (home) => `, von ${home} entfernen`,
  notAddedTo: (name, home) => `${name} wurde nicht zu ${home} hinzugefügt`,
  notTakenOff: (name, home) => `${name} wurde nicht von ${home} entfernt`,
  settings: {
    general: "Allgemein",
    name: "Name",
    room: "Raum",
    showAs: "Anzeigen als",
    readings: "Messwerte",
    inRoomSummaries: "In Raumübersichten einbeziehen",
    countsFor: (places) => `Zählt für ${places}`,
    leftOutOf: (places) => `Zählt nicht für ${places}`,
    and: (room, category) => `${room} und ${category}`,
    motion: "Bewegung",
    motionSettings: "Bewegungseinstellungen",
    noMotionSettings: "Es hat keine, die sich ändern lassen",
    runningAndFinishedTitle: "Läuft und fertig",
    runningAndFinished: "Läuft und fertig",
    noPower: "Es misst keinen Strom",
    measuresTogether: "Es misst seine Schalter zusammen",
    firmwareAndConnection: "Firmware und Verbindung",
    firmware: "Firmware",
    checkForUpdate: "Nach Update suchen",
    checkConnection: "Verbindung prüfen",
    cancelUpdate: "Update abbrechen",
    stopUpdate: "Update stoppen",
    repair: "Reparieren",
    history: "Verlauf",
    keepHistory: "Verlauf speichern",
    removeDevice: "Gerät entfernen",
    notMoved: (name) => `${name} wurde nicht verschoben`,
    notShownAs: (name, type) =>
      `${name} konnte nicht als ${type} angezeigt werden`,
    notIncluded: (name) => `${name} wurde nicht in Raumübersichten einbezogen`,
    notLeftOut: (name) => `${name} wurde nicht aus Raumübersichten genommen`,
    historyNotKept: (name) =>
      `Der Verlauf von ${name} wird weiterhin nicht gespeichert`,
    connectionNotChecked: (name) =>
      `Die Verbindung von ${name} wurde nicht geprüft`,
    updateAvailable: (name) => `Für ${name} ist ein Update verfügbar.`,
    upToDate: (name) => `${name} ist auf dem neuesten Stand.`,
    didntAnswer: (name) => `${name} hat nicht geantwortet.`,
    connected: (name) => `${name} ist verbunden.`,
    updateStopped: (name) => `Das Update von ${name} ist gestoppt.`,
    repaired: (name) => `${name} ist repariert.`,
  },
  showAs: {
    title: (name) => `${name} anzeigen als`,
    about: "Was daran angeschlossen ist. Es ändert sich, sobald du wählst.",
    light: "Licht",
    appliances: "Geräte",
    alwaysOn: "Immer an",
    other: "Anderes",
    otherAppliance: "Anderes, ein Gerät",
    otherAlwaysOn: "Anderes, immer an",
    whatIsIt: "Was ist es?",
    namedAs: (name) => `Heißt ${name}`,
    done: "Fertig",
  },
  alwaysOn: {
    power: "Ein/Aus",
    on: "Ein",
    off: "Aus",
    turnOff: "Ausschalten …",
    turnOn: "Einschalten",
    question: (name) => `${name} ausschalten?`,
    warms: "Was darin ist, beginnt sich zu erwärmen.",
    network: `Geräte in seinem Netzwerk verlieren die Verbindung, und ${productName} erreicht das Gerät danach vielleicht nicht mehr, um es wieder einzuschalten.`,
    staysOff: "Das Gerät bleibt aus, bis jemand es wieder einschaltet.",
    confirm: "Ausschalten",
    cancel: "Abbrechen",
  },
  power: {
    using: (watts) =>
      `Verbraucht ${number("de", watts, { maximumFractionDigits: watts < 10 ? 1 : 0 })} W`,
    notUsing: "Verbraucht keinen Strom",
  },
  finished: {
    at: (time) => `Um ${time} fertig`,
    yesterdayAt: (time) => `Gestern um ${time} fertig`,
  },
  edit: {
    renameTitle: "Dieses Gerät umbenennen",
    renameAbout: "Bleibt das Feld leer, wird es nach seinem Raum benannt.",
    forgetTitle: (name) => `Verlauf von ${name} nicht mehr speichern?`,
    forgetAbout: `${productName} löscht, was es davon gespeichert hat, und speichert nichts mehr, bis du das wieder einschaltest.`,
    removeTitle: (name) => `${name} entfernen?`,
    removeAbout: (app) =>
      `Es verlässt ${network(app)}, und ${productName} vergisst es mit seinem Raum und Namen. Um es wieder zu verwenden, setz es zurück und füg es erneut hinzu.`,
    leftAbout: (app) =>
      `Es ist nicht mehr mit ${withNetwork(app)} gekoppelt, wie nach einem Zurücksetzen, deshalb kommt nichts mehr bei ihm an. ${productName} vergisst es mit seinem Raum und Namen. Um es stattdessen zu behalten, setz es zurück und füg es erneut hinzu.`,
    didNotAnswer: (name) => `${name} hat nicht geantwortet`,
    didNotAnswerAbout: `Es ist vielleicht ausgeschaltet oder außer Reichweite. Trotzdem entfernen? ${productName} vergisst es, aber das Gerät versucht vielleicht weiter beizutreten, bis es zurückgesetzt wird.`,
    cannotLeave: (name, app) => `${name} kann ${network(app)} nicht verlassen`,
    cannotLeaveAbout: (app) =>
      `${app ?? "Seine App"} läuft nicht. Trotzdem entfernen? ${productName} vergisst es, aber das Gerät versucht vielleicht weiter beizutreten, bis es zurückgesetzt wird.`,
    name: "Name",
    notRenamed: (name) => `${name} wurde nicht umbenannt`,
    historyNotDeleted: (name) => `Der Verlauf von ${name} wurde nicht gelöscht`,
    notRemoved: (name) => `${name} wurde nicht entfernt`,
    cancel: "Abbrechen",
    save: "Sichern",
    deleteHistory: "Verlauf löschen",
    deleting: "Wird gelöscht …",
    remove: "Entfernen",
    removeAnyway: "Trotzdem entfernen",
    removing: "Wird entfernt …",
  },
  line: {
    battery: (percent) =>
      `Batterie ${number("de", percent / 100, { style: "percent" })}`,
    pressedJustNow: (press) => `${press}, gerade eben`,
    notCounting: (place) => `Zählt nicht für ${place}`,
    updateOf: (name) => `Update von ${name}`,
  },
  roomOf: (name) => `Raum von ${name}`,
  newRoom: "Neuer Raum …",
  problems: {
    gone: "Es ist nicht mehr da.",
    coreProblem: `${productName} hatte ein Problem. Versuch es gleich noch einmal.`,
    noAnswer: `${productName} hat nicht geantwortet. Prüf, ob es eingeschaltet ist, und versuch es dann noch einmal.`,
    deviceGone: "Dieses Gerät ist nicht mehr da.",
    coreProblemNow: `${productName} hatte ein Problem. Versuch es noch einmal.`,
    cantReach: `${productName} ist nicht erreichbar. Versuch es noch einmal.`,
  },
  frame: {
    stopped: (app, page) => `„${page}“ von ${app} funktioniert nicht mehr`,
    didntOpen: (app, page) => `„${page}“ von ${app} wurde nicht geöffnet`,
    keepsWorking: (app) =>
      `Was ${app} zum Zuhause beiträgt, funktioniert weiter.`,
    tryAgain: "Erneut versuchen",
    opening: (page) => `„${page}“ wird geöffnet …`,
    title: (app, page) => `${app}: ${page}`,
  },
};
