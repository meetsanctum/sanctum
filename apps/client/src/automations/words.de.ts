import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import { de as appState } from "../app-state-words.de";
import { productName } from "../brand";
import type { en } from "./words.en";

// What Automations says in German.

const quoted = (title: string) => `„${title}“`;
const inSettings = (app: string) => `in den Einstellungen für ${app}`;
// A step's sentence starts with a capital. Inside a line, nouns and names
// keep theirs, so only a leading article or "alle" and "jede" lose it:
// "…, dann das Licht im Raum Office ausschalten".
const leadingArticle =
  /^(?:Der|Die|Das|Den|Dem|Des|Ein|Eine|Einen|Einem|Einer|Alle|Jede|Jeden|Jedes)(?=\s)/u;

export const de: Words<typeof en> = {
  automations: "Automationen",
  automation: "Automation",
  newAutomation: "Neue Automation",
  editAutomation: "Automation bearbeiten",
  groups: {
    time: "Zeit",
    sun: "Sonnenaufgang und -untergang",
    motion: "Bewegung",
    byHand: "Von Hand",
    devices: "Geräte",
    other: "Andere",
  },
  more: "Weitere",
  sections: { trigger: "Wenn", condition: "Und", step: "Dann" },
  then: "dann",
  run: "Ausführen",
  runNamed: (name) => `${name} ausführen`,
  runningNow: "Wird ausgeführt …",
  edit: "Bearbeiten",
  gone: "Diese Automation gibt es nicht mehr. Sie wurde vielleicht anderswo gelöscht.",

  notLoaded: "Die Automationen wurden nicht geladen",
  loading: "Automationen werden geladen",
  noneYet: "Noch keine Automationen",
  intro:
    "Eine Automation erledigt Dinge für dich: zu einer Uhrzeit, bei Sonnenaufgang oder -untergang oder wenn sich ein Gerät ändert. Sie kann auch eine einzige Taste sein, die mehrere Dinge auf einmal tut. Erstelle eine mit „Neue Automation“; sie liest sich etwa so:",
  examples: [
    "Bei Sonnenuntergang das Licht in einem Raum einschalten",
    "Um 07:00 wochentags eine Stimmung starten",
    "Von Hand: jedes Licht im Zuhause ausschalten",
  ],
  nextAt: (name, time) => `Als Nächstes: ${name} um ${time}`,
  noTrigger: "Kein Auslöser",
  cantRunUntilChanged: "Kann erst laufen, wenn sie geändert wurde",
  andThen: (before, start, rest = "") =>
    `${before}, dann ${`${start}`.replace(leadingArticle, (article) => article.toLowerCase())}${rest}`,

  day: {
    today: "heute",
    yesterday: "gestern",
    tomorrow: "morgen",
    last: (weekday) => `letzten ${weekday}`,
    next: (weekday) => `nächsten ${weekday}`,
  },
  dayFirst: {
    today: "Heute",
    yesterday: "Gestern",
    tomorrow: "Morgen",
    last: (weekday) => `Letzten ${weekday}`,
    next: (weekday) => `Nächsten ${weekday}`,
  },
  moment: (day, time) => `${day.first} um ${time}`,
  status: {
    ran: "Ausgeführt",
    failed: "Fehlgeschlagen",
    skipped: "Übersprungen",
    stopped: "Gestoppt",
    running: "Läuft",
    waiting: "Wartet auf Ausführung",
    off: "Aus",
  },
  statusOn: {
    ran: (day) => `${day.first} ausgeführt`,
    failed: (day) => `${day.first} fehlgeschlagen`,
    skipped: (day) => `${day.first} übersprungen`,
    stopped: (day) => `${day.first} gestoppt`,
  },
  nextAtTime: (time) => `Als Nächstes um ${time}`,
  laterToday: "Später heute",
  runReasons: {
    conditions: "Übersprungen: Eine Bedingung war nicht erfüllt",
    busy: "Übersprungen: Sie lief noch",
    missed: `Übersprungen: ${productName} lief da nicht`,
    broken: "Übersprungen: Sie konnte nicht laufen",
    unreached: "Übersprungen: Kein Schritt wurde erreicht",
    restarted: "Gestoppt: Sie hat neu begonnen",
    changed: "Gestoppt: Sie wurde geändert",
  },
  stepsFailed: (failed, steps) =>
    `${failed} von ${steps} Schritten fehlgeschlagen`,
  itFailed: "Sie ist fehlgeschlagen",
  runBy: "Ausgeführt von",
  runByHand: "Von Hand ausgeführt",
  runOn: (device) => `Auf ${device} ausgeführt`,

  nextOnceChanged: "Als Nächstes: sobald sie geändert wurde",
  nextOnceRunsAgain: "Als Nächstes: sobald sie wieder laufen kann",
  next: (moment) => `Als Nächstes: ${moment}`,
  keptBy: (app) =>
    `${app} verwaltet diese Automation, deshalb wird sie in ${app} geändert.`,
  cantRunUntilItsChanged: "Sie kann erst laufen, wenn sie geändert wurde",
  oneProblem: (problem, fix) => `${problem}. ${fix}`,
  problems: (count, fix) =>
    `${plural("de", count, { one: "# Karte muss geändert werden.", other: "# Karten müssen geändert werden." })} ${fix}`,
  changeIn: (app) => `Ändere sie in ${app}.`,
  editToFix: "Bearbeite sie, um das zu beheben.",
  openSettingsOf: (app) => `Einstellungen für ${app} öffnen`,
  runsNotLoaded: (name) => `Die Ausführungen von ${name} wurden nicht geladen`,
  runsOnItsOwn: "Läuft von selbst",
  notTurnedOn: "„Läuft von selbst“ wurde nicht eingeschaltet",
  notTurnedOff: "„Läuft von selbst“ wurde nicht ausgeschaltet",
  history: "Verlauf",
  loadingRuns: "Ausführungen werden geladen …",
  notRunYet: "Sie wurde noch nicht ausgeführt.",
  runsKept: "Die letzten 50 Ausführungen werden aufbewahrt.",
  step: {
    done: "Erledigt",
    failed: "Fehlgeschlagen",
    notReached: "Nicht erreicht",
    stopped: "Gestoppt",
    running: "Läuft",
    passed: "Erfüllt",
    notMet: "Nicht erfüllt",
    skipped: "Übersprungen",
  },
  didntRun: (name) => `${name} wurde nicht ausgeführt`,
  notConfirmed: (name) =>
    `Es ließ sich nicht bestätigen, dass ${name} ausgeführt wurde`,
  checkHistory: "Sieh im Verlauf nach, bevor du sie erneut ausführst.",

  blocked: {
    paused: (app) => `Kann nicht laufen, während ${app} pausiert ist`,
    off: (app) => `Kann nicht laufen, während ${app} aus ist`,
    notRunning: (app) => `Kann nicht laufen, während ${app} nicht läuft`,
    without: (permissions) => `Kann ohne ${permissions} nicht laufen`,
    untilChanged: (app) => `Kann erst laufen, wenn ${app} sie ändert`,
  },
  quoted,
  blockedTitle: {
    paused: (app) => `Sie kann nicht laufen, während ${app} pausiert ist`,
    off: (app) => `Sie kann nicht laufen, während ${app} aus ist`,
    notRunning: (app) => `Sie kann nicht laufen, während ${app} nicht läuft`,
    without: (permissions) => `Sie kann ohne ${permissions} nicht laufen`,
    cantRun: "Sie kann nicht laufen",
  },
  blockedDetail: {
    paused: (app, permission) =>
      `${app} braucht ${quoted(permission)}. Schalte sie ${inSettings(app)} wieder ein.`,
    pausedOff: (app) =>
      `${app} braucht eine Berechtigung, die aus ist. Schalte sie ${inSettings(app)} wieder ein.`,
    stopped: (app) => `${app} startet wieder, wenn ${productName} neu startet.`,
    off: (app) => `Schalte sie ${inSettings(app)} wieder ein.`,
    failed: (app) =>
      `${app} ${appState.givenUpInline}. Starte sie ${inSettings(app)} neu.`,
    down: (app) =>
      `${app} startet von selbst wieder, und dann kann diese Automation laufen.`,
    needsOne: (app) =>
      `${app} braucht diese Berechtigung für diese Automation. Schalte sie ${inSettings(app)} ein.`,
    needsMore: (app) =>
      `${app} braucht diese Berechtigungen für diese Automation. Schalte sie ${inSettings(app)} ein.`,
    lacksOne: (app) =>
      `${app} verwaltet sie und hat diese Berechtigung nicht mehr. Schalte sie ${inSettings(app)} wieder ein.`,
    lacksMore: (app) =>
      `${app} verwaltet sie und hat diese Berechtigungen nicht mehr. Schalte sie ${inSettings(app)} wieder ein.`,
    suspended: (problem, app) => `${problem}. Ändere sie in ${app}.`,
  },

  hints: {
    trigger: "was sie startet",
    condition: "nur wenn diese zutreffen · optional",
    step: "was sie tut, der Reihe nach",
  },
  add: {
    trigger: "Auslöser hinzufügen",
    condition: "Bedingung hinzufügen",
    step: "Schritt hinzufügen",
  },
  runModes: {
    single: "Den neuen Durchlauf überspringen",
    restart: "Stoppen und neu beginnen",
    queued: "Nach diesem Durchlauf ausführen",
    parallel: "Beide gleichzeitig ausführen",
  },
  addTriggerAndStep:
    "Füge einen Auslöser und einen Schritt hinzu, um zu sichern",
  addTrigger: "Füge einen Auslöser hinzu, um zu sichern",
  addStep: "Füge einen Schritt hinzu, um zu sichern",
  fillIn: (cards) =>
    plural("de", cards, {
      one: "Fülle # Karte aus, um zu sichern",
      other: "Fülle # Karten aus, um zu sichern",
    }),
  notSaved: (name) => `${name} wurde nicht gesichert`,
  notAdded: (name) => `${name} konnte nicht hinzugefügt werden`,
  saving: "Wird gesichert …",
  keptThere: (app) =>
    `${app} verwaltet diese Automation, deshalb wird sie dort geändert.`,
  madeAnotherWay:
    "Diese Automation wurde auf anderem Weg erstellt. Du kannst sie hier lesen, aber nicht ändern.",
  namedAfter: "Nach dem benannt, was sie tut, bis du ihr einen Namen gibst",
  trySteps: "Schritte testen",
  notInThisVersion: "In dieser Version nicht verfügbar",
  ifStartsAgain: "Wenn sie erneut startet, während sie noch läuft",
  deleteAutomation: "Automation löschen",
  allOptions: "Alle Optionen",
  allOptionsDetail:
    "Jeder Wert, den diese Karte haben kann, auch die, die ihr Satz auslässt.",
  deleteNamed: (name) => `${name} löschen?`,
  deleteDetail:
    "Sie läuft nicht mehr, und ihr Verlauf wird mit gelöscht. Das kann nicht widerrufen werden.",
  notDeleted: (name) => `${name} wurde nicht gelöscht`,
  discard: "Änderungen verwerfen?",
  discardDetail: "Was du hier geändert hast, ist noch nicht gesichert.",
  keepEditing: "Weiter bearbeiten",
  discardChanges: "Änderungen verwerfen",
  pieceGone: (piece) => `${piece} gibt es nicht mehr`,
  moveUp: "Nach oben",
  moveDown: "Nach unten",
  remove: "Entfernen",
  invalidWorkflow:
    "Sie kann so nicht gesichert werden. Prüfe die hier markierten Karten.",

  chooser: {
    trigger:
      "Was startet sie? Wähle etwas aus; den Rest füllst du auf seiner Karte aus.",
    condition: "Sie läuft nur, solange das zutrifft.",
    step: "Was soll sie tun?",
  },
  search: {
    trigger: "Auslöser suchen",
    condition: "Bedingungen suchen",
    step: "Schritte suchen",
  },
  nothingMatches: (query) => `Nichts passt zu „${query}“.`,

  days: "Tage",
  when: "Wann",
  before: "Vorher",
  after: "Danach",
  minutesBefore: "Minuten vorher",
  minutesAfter: "Minuten danach",
  minutes: "Minuten",
  level: "Stufe",
  lightLevel: "Lichtwert",
  minutesUnit: "Minuten",
  usual: (label) => `Übliche Werte für ${label}`,
  levelNow: (name, level) => `${name} ist jetzt auf ${level}`,
  readsNow: (name, level) => `${name} misst jetzt ${level}`,
  lowerTo: (temperature) => `Auf ${temperature} senken`,
  raiseTo: (temperature) => `Auf ${temperature} erhöhen`,
  setToNow: (name, temperature) =>
    `${name} ist jetzt auf ${temperature} eingestellt`,
  on: "Ein",
  off: "Aus",
  noRoom: "Kein Raum",
  everywhere: "Überall",
  floors: "Etagen",
  rooms: "Räume",
  zones: "Zonen",
  useJson: 'Nutze JSON, zum Beispiel { "on": true }',

  wholeHome: "das ganze Zuhause",
  wholeHomeAfterIn: "ganzen Zuhause",
  wholeHomeFirst: "Das ganze Zuhause",
  placePreposition: {
    home: "im",
    room: "im Raum",
    floor: "auf der Etage",
    zone: "in der Zone",
  },
  daysSaid: {
    everyDay: "jeden Tag",
    weekdays: "wochentags",
    weekends: "am Wochenende",
    each: {
      mon: "montags",
      tue: "dienstags",
      wed: "mittwochs",
      thu: "donnerstags",
      fri: "freitags",
      sat: "samstags",
      sun: "sonntags",
    },
    some: (days) => `jeden ${days}`,
  },
  daysCard: {
    everyDay: "Jeden Tag",
    weekdays: "Wochentags",
    weekends: "Am Wochenende",
    each: {
      mon: "Montags",
      tue: "Dienstags",
      wed: "Mittwochs",
      thu: "Donnerstags",
      fri: "Freitags",
      sat: "Samstags",
      sun: "Sonntags",
    },
  },
  offset: {
    onTheDot: "pünktlich",
    before: (minutes) =>
      plural("de", minutes, {
        one: "# Minute vorher",
        other: "# Minuten vorher",
      }),
    after: (minutes) =>
      plural("de", minutes, {
        one: "# Minute danach",
        other: "# Minuten danach",
      }),
  },
  offsetCard: {
    onTheDot: "Pünktlich",
    before: (minutes) => `${number("de", minutes)} Min. vorher`,
    after: (minutes) => `${number("de", minutes)} Min. danach`,
  },
  forMinutes: (minutes) =>
    plural("de", minutes, { one: "# Minute", other: "# Minuten" }),
  forMinutesCard: (minutes) => `${number("de", minutes)} Min.`,
  operators: {
    equals: "ist",
    not_equals: "ist nicht",
    is_on: "ist ein",
    is_off: "ist aus",
    below: "ist unter",
    above: "ist über",
  },
  valueOn: "ein",
  valueOff: "aus",
  anyPress: "Beliebiges Drücken",
  choose: {
    room: "Raum wählen",
    floor: "Etage wählen",
    zone: "Zone wählen",
    device: "Gerät wählen",
    one: "Eins wählen",
    time: "Uhrzeit wählen",
    howLong: "Dauer wählen",
    lightLevel: "Lichtwert wählen",
    level: "Stufe wählen",
    temperature: "Temperatur wählen",
    any: "Wählen",
  },
  any: {
    room: "jeder Raum",
    floor: "jede Etage",
    zone: "jede Zone",
    device: "jedes Gerät",
    place: "überall",
    value: "beliebig",
  },

  problem: {
    sharedId: "Zwei Karten haben dieselbe ID",
    leadsToNothing: "Eine Karte führt zu einer, die es nicht gibt",
    appMissing: "Die App, von der das kommt, ist nicht installiert",
    cardGone: "Diese Karte gibt es nicht mehr",
    appCardGone: (app) => `${app} hat diese Karte nicht mehr`,
    unchecked: "Ihre Einstellungen konnten nicht geprüft werden",
    namedMissing: {
      room: "Der genannte Raum ist nicht da",
      floor: "Die genannte Etage ist nicht da",
      zone: "Die genannte Zone ist nicht da",
      device: "Das genannte Gerät ist nicht da",
      entity: "Was sie nennt, ist nicht da",
    },
    namedRemoved: {
      room: "Der genannte Raum wurde entfernt",
      floor: "Die genannte Etage wurde entfernt",
      zone: "Die genannte Zone wurde entfernt",
      device: "Das genannte Gerät wurde entfernt",
      entity: "Was sie nennt, wurde entfernt",
    },
    lacksThis: "Das genannte Gerät hat das nicht",
    cantDoThis: "Das genannte Gerät kann das nicht",
    deviceCantDoThis: (device) => `${device} kann das nicht`,
    cantTakeThis: "Das genannte Gerät kann das nicht annehmen",
    noButtons: "Das genannte Gerät hat keine Tasten",
    noSuchButton: "Das genannte Gerät hat keine solche Taste",
    noSuchPress: "Das genannte Gerät kennt dieses Drücken nicht",
    deviceNoSuchPress: (device) => `${device} kennt dieses Drücken nicht`,
    noAppBrings: "Keine App bringt mit, was sie nennt",
    needsWhen: "Sie braucht eine Karte unter „Wenn“",
    needsThen: "Sie braucht eine Karte unter „Dann“",
    noPath: "Keine Karte unter „Wenn“ führt zu einer unter „Dann“",
    holdNeedsState:
      "Wähle, was sich ändert, bevor du wählst, wie lange es anhält",
    timesMustDiffer: "Die beiden Uhrzeiten müssen sich unterscheiden",
    chooseWhat: "Wähle, worum es geht",
    notHeld: (app, permission) => `${app} hat ${quoted(permission)} nicht`,
    mustNamePart: (app) => `${app} muss hier einen Teil eines Geräts nennen`,
    mustNameDevice: (app) => `${app} muss hier ein Gerät nennen`,
    ownItemsOnly: (app) => `${app} kann hier nur eigene Einträge nutzen`,
    notRunning: (app) => `${app} läuft nicht`,
    paused: (app) => `${app} ist pausiert`,
    needsValue: "Hier fehlt ein Wert",
    tooSmall: "Dieser Wert ist zu klein",
    tooLarge: "Dieser Wert ist zu groß",
    moreThan: (limit) => `Nutze mehr als ${limit}`,
    orMore: (limit) => `Nutze ${limit} oder mehr`,
    lessThan: (limit) => `Nutze weniger als ${limit}`,
    orLess: (limit) => `Nutze ${limit} oder weniger`,
    characters: (count) =>
      plural("de", count, { one: "# Zeichen", other: "# Zeichen" }),
    items: (count) =>
      plural("de", count, { one: "# Eintrag", other: "# Einträge" }),
    fields: (count) =>
      plural("de", count, { one: "# Feld", other: "# Felder" }),
    chooseOption: "Wähle eine seiner Optionen",
    format: "Dieser Wert ist nicht so geschrieben, wie er sein muss",
    useNumber: "Nutze eine Zahl",
    useWholeNumber: "Nutze eine ganze Zahl",
    useText: "Nutze Text",
    chooseTrueOrFalse: "Wähle wahr oder falsch",
    wrongType: "Dieser Wert hat den falschen Typ",
    unknownField: "Dieses Feld wird nicht angenommen",
    doesntFit: "Dieser Wert passt nicht",
  },
};
