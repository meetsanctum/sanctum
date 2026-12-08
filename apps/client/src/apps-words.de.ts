import { plural, type Words } from "@meetsanctum/app-sdk/words";

import { failureWindow } from "./app-state-words.de";
import type { en } from "./apps-words.en";
import { productName } from "./brand";

// What adding and managing apps says in German.

const freeUp = (app: string, amount: string) =>
  `Um ${app} hinzuzufügen, gib ${amount} frei. ${productName} hält etwas Speicher für Updates und deine anderen Apps frei.`;

export const de: Words<typeof en> = {
  turnOff: "Ausschalten",

  page: {
    pinHint:
      "Angeheftete Apps stehen oben in der Seitenleiste, vier pro Zeile und in dieser Reihenfolge, auf jedem Gerät im Zuhause. Drück auf eine App, um sie anzuheften oder zu lösen. Zieh eine angeheftete App, um sie zu verschieben.",
    pinned: "Angeheftet",
    nothingPinned: "Noch ist nichts angeheftet.",
    notPinned: "Nicht angeheftet",
    allPinned: "Alle Apps sind angeheftet.",
    pin: (app) => `${app} anheften`,
    unpin: (app) => `${app} lösen`,
    moveHint: "Mit den Pfeiltasten verschiebst du sie.",
    moved: (app, position, count) => `${app}, ${position} von ${count}`,
    search: "Apps durchsuchen",
    noMatch: (query) => `Keine Apps passen zu „${query}“.`,
    starting: "Deine Apps starten noch. Sie erscheinen hier gleich.",
  },

  add: {
    notKnown: "Gerade nicht bekannt",
    upTo: (size) => `Bis zu ${size}`,
    about: (size) => `Etwa ${size}`,
    updateSanctum: `${productName} aktualisieren`,
    needsNewer: (app) => `${app} braucht ein neueres ${productName}`,
    updateThenAdd: (app) =>
      `Aktualisiere ${productName} und füge dann ${app} hinzu.`,
    outOfDate: (app) => `${app} ist veraltet`,
    newerWithUpdate: (app) =>
      `Eine neuere Version von ${app} kommt mit einem Update von ${productName}. Aktualisiere ${productName} und füge dann ${app} hinzu.`,
    notEnoughMemory: (app) => `Nicht genug Arbeitsspeicher für ${app}`,
    turnOffAnApp: (app) =>
      `Um ${app} hinzuzufügen, schalte eine App aus, die du nicht verwendest. Deine anderen Apps belegen den Arbeitsspeicher, den ${app} braucht.`,
    showApps: "Apps zeigen",
    moreMemoryThan: (app) =>
      `${app} braucht mehr Arbeitsspeicher, als ${productName} ihr geben kann.`,
    notEnoughStorage: (app) => `Nicht genug Speicher für ${app}`,
    freeUp,
    freeUpSome: (app) => freeUp(app, "etwas Speicher"),
    freeUpSpace: "Speicher freigeben",
    couldntAdd: (app) => `${app} konnte nicht hinzugefügt werden`,
    changedMeanwhile:
      "Sie hat sich inzwischen geändert, etwa weil sie auf einem anderen Gerät hinzugefügt wurde. Schließ dies und sieh noch einmal nach.",
    cantAddNow: `${productName} kann sie gerade nicht hinzufügen. Schließ dies und sieh noch einmal nach.`,
    didntStart: (app) => `${app} ist nicht gestartet`,
    addedNotStarted: `Sie ist hinzugefügt, aber ${productName} konnte sie nicht starten. ${productName} versucht es beim nächsten Neustart erneut.`,
    didntClose: "Das wurde nicht geschlossen",
    question: (app) => `${app} hinzufügen?`,
    needs: "Sie braucht Folgendes, um zu funktionieren:",
    startsWith: (count) =>
      count === 1
        ? "Sie startet auch mit dieser Berechtigung, die du in ihren Einstellungen ausschalten kannst:"
        : "Sie startet auch mit diesen Berechtigungen, die du in ihren Einstellungen ausschalten kannst:",
    adding: "Wird hinzugefügt …",
    add: "Hinzufügen",
  },

  permissions: {
    title: "Berechtigungen",
    hint: "Du kannst jede jederzeit ausschalten",
    asked: (when) => `Wird angefragt, ${when}.`,
    needed: "Erforderlich",
    couldntConfirm: (permission, granting) =>
      `Es ließ sich nicht bestätigen, ob „${permission}“ ${granting ? "eingeschaltet" : "ausgeschaltet"} wurde`,
    checkIn: (app) =>
      `Prüf diese Berechtigung in den Einstellungen von ${app}.`,
    notSwitched: (permission, granting) =>
      `„${permission}“ wurde nicht ${granting ? "eingeschaltet" : "ausgeschaltet"}`,
    notGivenInTime: (app) =>
      `${productName} konnte sie ${app} nicht rechtzeitig geben.`,
    notTakenInTime: (app) =>
      `${productName} konnte sie nicht rechtzeitig zurücknehmen, daher hat ${app} sie noch.`,
    underWay: (app) =>
      `Eine andere Änderung an ${app} läuft noch. Versuch es gleich noch einmal.`,
    turnOffQuestion: (permission, app) =>
      `„${permission}“ für ${app} ausschalten?`,
    pauses: (app) =>
      `${app} braucht sie, um zu funktionieren, und pausiert, bis du sie wieder einschaltest.`,
    inQuestion: (title) => `„${title}“`,
    allow: (app, titles) => `${titles} für ${app} erlauben?`,
    switchOffAgain: (app) =>
      `Du kannst sie in den Einstellungen von ${app} wieder ausschalten.`,
    notNow: "Jetzt nicht",
    allowButton: "Erlauben",
  },

  adds: {
    kinds: {
      light: { one: "Licht", other: "Lichter", first: "Lichter" },
      switch: { one: "Schalter", other: "Schalter", first: "Schalter" },
      button: { one: "Taster", other: "Taster", first: "Taster" },
      sensor: { one: "Sensor", other: "Sensoren", first: "Sensoren" },
      motion: {
        one: "Bewegungssensor",
        other: "Bewegungssensoren",
        first: "Bewegungssensoren",
      },
      contact: {
        one: "Kontaktsensor",
        other: "Kontaktsensoren",
        first: "Kontaktsensoren",
      },
      media: { one: "Mediaplayer", other: "Mediaplayer", first: "Mediaplayer" },
      audio: {
        one: "smarter Lautsprecher",
        other: "smarte Lautsprecher",
        first: "Smarte Lautsprecher",
      },
      thermostat: {
        one: "Thermostat",
        other: "Thermostate",
        first: "Thermostate",
      },
      power: {
        one: "Strommesser",
        other: "Strommesser",
        first: "Strommesser",
      },
    },
    devicesItBrings: "Mitgebrachte Geräte",
    addThem: "Füge sie unter Einstellungen → Geräte hinzu",
    widget: "Widget",
    widgets: "Widgets",
    drawnFromSample: "Anhand ihres Beispiels dargestellt",
    onHome: "Auf „Zuhause“, nach den Räumen",
    onHomeOnce: (app) => `Auf „Zuhause“, sobald ${app} es zeigt`,
    cells: (columns, rows) => `${columns} × ${rows} Zellen`,
    widgetPreview: (widget) =>
      `Vorschau der Karte „${widget}“ mit Beispielinhalt`,
    roomSection: "Raumbereich",
    drawnFromSamples: "Anhand ihrer Beispiele dargestellt",
    inNoRoom: "Noch in keinem Raum",
    inRooms: (rooms) =>
      `In ${plural("de", rooms, { one: "# Raum", other: "# Räumen" })}, in der Zeile jedes Raums`,
    sampleOn: (tile) => `${tile}, eingeschaltet`,
    tilesPreview: (app, samples) =>
      `Vorschau der Kacheln von ${app} in der Zeile eines Raums: ${samples}`,
    buttonsPreview: (app, samples) =>
      `Vorschau der Schaltflächen von ${app} in der Zeile eines Raums: ${samples}`,
    livingRoom: "Wohnzimmer",
    devicePages: "Geräteseiten",
    inOwnDetail: (devices) =>
      devices === 0
        ? "Auf den Detailseiten der Geräte, die sie mitbringt"
        : devices === 1
          ? "Auf der Detailseite des Geräts, das sie mitbringt"
          : `Auf den Detailseiten der ${devices} Geräte, die sie mitbringt`,
    inKindsDetail: (kinds) => `Auf den Detailseiten für ${kinds}`,
    inYourDetail: (devices, kinds) =>
      devices === 1
        ? `Auf der Detailseite deines Geräts (${kinds})`
        : `Auf den Detailseiten deiner ${devices} Geräte (${kinds})`,
    workflowPieces: "Bausteine für Automationen",
    withSampleValues: "Mit Beispielwerten",
    pieceKinds: {
      triggers: "Auslöser",
      conditions: "Bedingung",
      steps: "Schritt",
    },
    usedBy: (automations) =>
      automations === 0
        ? "Noch von keiner Automation verwendet"
        : `Von ${plural("de", automations, { one: "# Automation", other: "# Automationen" })} verwendet`,
    shares: "Geteilte Informationen",
    sharesHint: "Andere Apps lesen sie mit deiner Erlaubnis",
    readByNone: "Noch von keiner anderen App gelesen",
    readBy: (apps) => `Gelesen von ${apps}`,
  },

  running: {
    title: "Wie sie läuft",
    underOnePercent: "Unter 1 %",
    noneLately: "Zuletzt keine",
    recent: (restarts) => `${restarts} in ${failureWindow}`,
    lastToday: (time, failure) => `Zuletzt um ${time}: ${failure}`,
    lastOn: (day, time, failure) => `Zuletzt am ${day} um ${time}: ${failure}`,
    onlyItRestarts: (app) =>
      `Nur ${app} startet neu, nie der Rest deines Zuhauses`,
    memoryLimit: (megabytes) =>
      `Bis zu ${megabytes} MB. Sie startet neu, wenn sie mehr braucht.`,
    processor: "Prozessor",
    halfCore: "Bis zu einem halben Kern",
    restarts: "Neustarts",
    data: "Ihre Daten",
    dataLimit: (megabytes) => `Ein eigener Bereich, bis zu ${megabytes} MB`,
    lastUpdate: "Ihr letztes Update",
    lastUpdateFrom: (version, day) =>
      `Von ${version} am ${day}. Ihre Daten von davor bleiben bis zum nächsten Update erhalten.`,
  },

  goBack: {
    text: (day, version, current) =>
      `Ihre Daten kehren zum Stand vor dem Update am ${day} zurück. Was sie seitdem gesichert hat, geht verloren, und Automationen, die sie verwenden, müssen eventuell angepasst werden. Einstellungen, die ${version} unterstützt, bleiben erhalten. Andere Einstellungen können zurückgesetzt werden oder verloren gehen. Sie bleibt bei ${version}, bis eine neuere Version als ${current} erscheint.`,
    to: (version) => `Zurück zu ${version}`,
    didntGoBack: (app, version) =>
      `${app} ist nicht zu ${version} zurückgekehrt`,
    question: (app, version) => `Zurück zu ${app} ${version}?`,
    goBack: "Zurückkehren",
  },

  turnOffApp: (app) => `${app} ausschalten`,
  notTurnedOff: (app) => `${app} wurde nicht ausgeschaltet`,
  turnOffQuestion: (app) => `${app} ausschalten?`,

  remove: {
    devices: (devices) =>
      plural("de", devices, {
        one: "Ihr Gerät verlässt dein Zuhause.",
        other: "Ihre # Geräte verlassen dein Zuhause.",
      }),
    widgets: (widgets) =>
      plural("de", widgets, {
        one: "Ihr Widget verschwindet von „Zuhause“.",
        other: "Ihre # Widgets verschwinden von „Zuhause“.",
      }),
    roomSections: "Was sie in Räumen zeigt, verschwindet ebenfalls.",
    automations: (automations) =>
      plural("de", automations, {
        one: "# Automation verwendet sie:",
        other: "# Automationen verwenden sie:",
      }),
    automationsOff: (names, automations, app) =>
      automations === 1
        ? `${names}. Sie wird ausgeschaltet und meldet, dass ${app} fehlt.`
        : `${names}. Sie werden ausgeschaltet und melden, dass ${app} fehlt.`,
    backWithDevices:
      "Fügst du sie innerhalb von 30 Tagen wieder hinzu, kommen ihre Geräte mit ihren Räumen und ihrem Verlauf sowie ihre Einstellungen zurück, wie sie waren.",
    back: "Fügst du sie innerhalb von 30 Tagen wieder hinzu, kommen ihre Einstellungen zurück, wie sie waren.",
    couldntCheck: (app) =>
      `Es ließ sich nicht prüfen, was mit ${app} verschwindet`,
    notRemoved: (app) => `${app} wurde nicht entfernt`,
    changingVersion:
      "Sie wechselt gerade die Version. Versuch es noch einmal, wenn das abgeschlossen ist.",
    app: (app) => `${app} entfernen`,
    question: (app) => `${app} entfernen?`,
    removing: "Wird entfernt …",
    remove: "Entfernen",
  },

  deleteData: {
    devices:
      "Ihre Geräte, deren Verlauf und ihre Einstellungen werden gelöscht. Fügst du sie wieder hinzu, musst du jedes Gerät erneut hinzufügen.",
    settings:
      "Ihre Einstellungen und was sie gesichert hat, werden gelöscht. Fügst du sie wieder hinzu, startet sie von vorn.",
    network: (app) =>
      `Sofern keine andere App ihr Netzwerk verwendet, wird es ebenfalls gelöscht, sodass jedes ${app}-Gerät erneut gekoppelt werden muss.`,
    ollama:
      "Sofern keine andere App Ollama verwendet, werden auch ihre geladenen Modelle gelöscht.",
    notAllDeleted: (app) =>
      `Die Daten von ${app} wurden nicht vollständig gelöscht`,
    cantNow: `Einiges ist vielleicht schon weg. ${productName} kann den Rest gerade nicht löschen. Versuch es gleich noch einmal. Klappt es weiterhin nicht, sieh nach einem Update.`,
    someGone: (reason) => `Einiges ist vielleicht schon weg. ${reason}`,
    now: (app) => `Daten von ${app} jetzt löschen`,
    question: (app) => `Daten von ${app} löschen?`,
    deleting: "Wird gelöscht …",
    delete: "Löschen",
  },

  lookForUpdates: "Nach Updates suchen",
  whatItDoes: "Was sie tut",
  showDevices: "Geräte zeigen",

  frame: {
    slow: (app) => `Das Öffnen von ${app} dauert länger als üblich.`,
    stopped: (app) => `Die Seite von ${app} funktioniert nicht mehr`,
    didntOpen: (app) => `Die Seite von ${app} wurde nicht geöffnet`,
  },
};
