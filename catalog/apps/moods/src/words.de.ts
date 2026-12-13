import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./words.en.js";

// What Moods says in German.

const sensorsAre = (count: number) => (count === 1 ? "ist" : "sind");
const untilBack = (count: number) =>
  count === 1
    ? "bis der Sensor wieder online ist"
    : "bis die Sensoren wieder online sind";

export const de: Words<typeof en> = {
  name: "Stimmungen",
  summary:
    "Stimmungen pro Raum und was Fernbedienungen und Bewegung mit seinem Licht tun.",
  reasons: {
    places: "Um Stimmungen für jeden Raum zu sichern.",
    lights: "Um deine Lichter einzustellen, wenn eine Stimmung startet.",
    presses:
      "Damit ein Druck auf eine Fernbedienung die gewählte Stimmung starten kann.",
    pressesAsked: "wenn du wählst, was ein Druck auf eine Fernbedienung tut",
    motion:
      "Um die Lichter eines Raums einzuschalten, wenn jemand hereinkommt.",
    motionAsked: "wenn du Lichter bei Bewegung einschaltest",
    lightLevel:
      "Um die Lichter eines Raums aus zu lassen, solange es hell genug ist.",
    lightLevelAsked: "wenn du eine Helligkeit für Bewegung wählst",
    workflows:
      "Damit Tastendrücke und Bewegung tun, was du für sie gewählt hast.",
    workflowsAsked: "mit Tastendrücken und Bewegung",
  },
  presses: "Tastendrücke",

  actions: {
    moods: "Stimmungen",
    createMood: "Eine Stimmung erstellen",
    updateMood: "Eine Stimmung ändern",
    deleteMood: "Eine Stimmung löschen",
    orderMoods: "Die Stimmungen eines Raums ordnen",
    runMood: "Eine Stimmung starten",
    previewMood: "Eine Stimmung als Vorschau zeigen",
    smartMoods: "Smarte Stimmungen",
    assignSmartMood: "Eine smarte Stimmung hinzufügen",
    updateSmartMood: "Eine smarte Stimmung ändern",
    presses: "Was die Tastendrücke einer Fernbedienung tun",
    choosePress: "Wählen, was ein Druck tut",
    schedules: "Zeitpläne",
    scheduleMood: "Eine Stimmung planen",
    unscheduleMood: "Eine Stimmung aus dem Zeitplan nehmen",
    setTurnOn: "Wählen, wie die Lichter eines Raums angehen",
    slotMotion: "Geplante Stimmung bei Bewegung starten",
    applySchedule: "Den Zeitplan eines Raums ausführen",
    motion: "Was Bewegung mit den Lichtern der Räume tut",
    setMotion: "Wählen, was Bewegung mit den Lichtern eines Raums tut",
  },
  runSentence: "{id} starten",
  samples: { aurora: "Aurora", reading: "Lesen", night: "Nacht" },

  smart: {
    groups: {
      color: "Farbe",
      calm: "Entspannung",
      focus: "Fokus",
      night: "Nacht",
      energy: "Energie",
    },
    moods: {
      "golden-hour": "Goldene Stunde",
      candlelight: "Kerzenschein",
      lavender: "Lavendel",
      "sea-glass": "Meerglas",
      hearth: "Kaminfeuer",
      "rose-garden": "Rosengarten",
      daylight: "Tageslicht",
      "clear-sky": "Klarer Himmel",
      reading: "Lesen",
      studio: "Atelier",
      "cool-mint": "Kühle Minze",
      "fresh-air": "Frische Luft",
      linen: "Leinen",
      glacier: "Gletscher",
      citrus: "Zitrus",
      "coral-reef": "Korallenriff",
      spring: "Frühling",
      solstice: "Sonnenwende",
      "blue-hour": "Blaue Stunde",
      lagoon: "Lagune",
      "northern-sky": "Nordhimmel",
      orchid: "Orchidee",
      jellyfish: "Qualle",
      papaya: "Papaya",
      rainforest: "Regenwald",
      midnight: "Mitternacht",
      moonlight: "Mondlicht",
      embers: "Glut",
      twilight: "Dämmerung",
      "night-light": "Nachtlicht",
      "deep-ocean": "Tiefsee",
      velvet: "Samt",
      stargazing: "Sternenhimmel",
      aurora: "Aurora",
      "crimson-pulse": "Purpurpuls",
      chromaluminescentdreamscape: "Chroma",
      "quiet-harbor": "Ruhiger Hafen",
      "circuit-bloom": "Schaltkreisblüte",
      "late-night-library-warm-corners": "Bibliothek",
      morningsunshinethatneverquiteends: "Sonnenaufgang",
    },
  },

  cancel: "Abbrechen",
  save: "Sichern",
  done: "Fertig",
  keepIt: "Behalten",
  aMood: "Eine Stimmung",
  aLight: "Ein Licht",
  lights: "Lichter",
  moodsOf: (room) => `Stimmungen in ${room}`,

  rooms: "Räume",
  roomsHint: "Ihre Stimmungen, Zeitpläne und wie ihre Lichter angehen",
  noRooms:
    "Räume mit Lichtern erscheinen hier. Räume und ihre Lichter richtest du in den Einstellungen ein.",
  holdsUntil: (mood, end) => `${mood} bis ${end}`,
  nextAt: (mood, start) => `${mood} um ${start}`,
  noSchedule: "Kein Zeitplan",
  moodCount: (count) =>
    count === 0
      ? "Noch keine Stimmungen"
      : count === 1
        ? "1 Stimmung"
        : `${count} Stimmungen`,
  turnsOnAsTheyWere: "Geht an wie vorher",
  onAndOffWithMotion: "An und aus mit Bewegung",
  onWithMotion: "An mit Bewegung",
  offWithNoMotion: "Aus ohne Bewegung",

  roomMoods: (room) => `Stimmungen in ${room}`,
  moods: "Stimmungen",
  edit: (mood) => `${mood} bearbeiten`,
  presets: "Vorlagen",
  browsePresets: "Vorlagen durchsuchen",
  searchPresets: (count) => `${count} Vorlagen durchsuchen`,
  collection: "Sammlung",
  allCollections: "Alle Sammlungen",
  noPresets: "Keine passenden Vorlagen",
  clearSearch: "Suche löschen",
  tryPreset: (name, room) =>
    `Probiere „${name}“ mit den Lichtern in „${room}“ aus.`,
  showingPreset: (name, room) => `Die Lichter in „${room}“ zeigen „${name}“.`,
  thisMood: "Diese Stimmung",
  copyLighting: "Raumbeleuchtung übernehmen",
  undo: "Widerrufen",
  moodBrightness: "Helligkeit der Stimmung",
  allLightsOff: "Alle Lichter aus",
  noDimmers: "Keine dimmbaren Lichter an",
  brightnessHelp:
    "Legt die Helligkeit des hellsten Lichts fest. Die anderen passen sich im gleichen Verhältnis an. Ausgeschaltete Lichter bleiben aus.",
  includeNewLights: "Neue Lichter einbeziehen",
  automaticLights: (room) =>
    `Neue Lichter in „${room}“ sind beim nächsten Start dieser Stimmung dabei.`,
  fixedLights: "Nur die bisherigen Lichter gehören zu dieser Stimmung.",
  scheduleWithMotion:
    "Geplante Stimmungen ändern Lichter, die schon an sind. Stimmungen mit Bewegung warten auf Bewegung, wenn alle Lichter aus sind.",
  newIn: (room) => `Neue Stimmung in ${room}`,
  runIn: (mood, room) => `${mood} in ${room} starten`,
  moreIn: (mood, room) => `Optionen für ${mood} in ${room}`,
  duplicate: "Duplizieren",
  copyOf: (mood) => `${mood} Kopie`,
  chooseRoom: "Raum auswählen",
  firstMood: "Erste Stimmung erstellen",
  slotOnly: "Nur in diesem Zeitraum, wenn alle Lichter aus sind.",
  slotOff:
    "Nur wenn Bewegung die Lichter eingeschaltet hat und niemand sie geändert hat.",
  replaceMotion:
    "Beim Sichern werden die Bewegungseinstellungen des Raums ersetzt. Bewegung wirkt dann nur zu den gewählten Zeiten.",
  legacyMotion: "Bewegung im ganzen Raum",
  slotWait: (name, when) => `Bewegung kann ${name} ab ${when} starten.`,
  newMood: "Neue Stimmung",
  dragToMove:
    "Ziehe eine Stimmung oder nutze die Pfeiltasten, um ihren Platz zu ändern.",
  noLights:
    "Stimmungen stellen die Lichter des Raums ein, und er hat noch keine.",

  previewMood: "Stimmungsvorschau",
  previewUnavailable: "Für die Vorschau sind keine Lichter verfügbar.",
  previewPartial: {
    title: "Einige Lichter haben die Stimmung nicht gezeigt",
    reason: "Prüfe, ob die Lichter online sind, und versuche es erneut.",
  },
  restoreFailed: {
    title:
      "Die vorherigen Lichteinstellungen ließen sich nicht wiederherstellen",
    reason: "Prüfe die Lichter und passe sie bei Bedarf an.",
  },
  previewFailed: {
    title: "Die Lichter haben die Stimmung nicht gezeigt",
    reason:
      "Sie ließ sich nicht an die Lichter senden. Versuche es gleich noch einmal.",
  },
  saveFailed: (mood) =>
    mood
      ? `Ob ${mood} gesichert wurde, ließ sich nicht bestätigen`
      : "Ob die Stimmung gesichert wurde, ließ sich nicht bestätigen",
  deleteFailed: (mood) =>
    `Ob ${mood} gelöscht wurde, ließ sich nicht bestätigen`,
  checkMoods:
    "Schließe die App und öffne sie wieder, um die Stimmungen des Raums zu prüfen, bevor du es noch einmal versuchst.",
  deleteAsk: (mood, scheduled) =>
    scheduled
      ? `${mood} löschen? Sie kommt auch aus dem Zeitplan.`
      : `${mood} löschen?`,
  delete: "Löschen",
  deleteMood: "Stimmung löschen",
  moodName: "Name",
  namePlaceholder: "Name der Stimmung",
  icon: "Symbol",
  icons: {
    sparkles: "Funkeln",
    armchair: "Sessel",
    baby: "Baby",
    bath: "Badewanne",
    bed: "Bett",
    "book-open": "Offenes Buch",
    briefcase: "Aktentasche",
    "cloud-moon": "Wolke und Mond",
    coffee: "Kaffee",
    dumbbell: "Hantel",
    film: "Film",
    flame: "Flamme",
    flower: "Blume",
    "gamepad-2": "Controller",
    heart: "Herz",
    house: "Haus",
    moon: "Mond",
    music: "Musik",
    palette: "Palette",
    "party-popper": "Partytröte",
    play: "Wiedergabe",
    star: "Stern",
    sun: "Sonne",
    sunrise: "Sonnenaufgang",
    sunset: "Sonnenuntergang",
    trees: "Bäume",
    utensils: "Besteck",
    waves: "Wellen",
    wine: "Wein",
    zap: "Blitz",
  },
  off: "Aus",
  on: "Ein",
  offline: "Offline",
  colour: "Farbe",

  schedule: "Zeitplan",
  everyDay: "Jeden Tag",
  now: "Jetzt",
  nothingScheduled: "Nichts geplant",
  dayNow: (summary, time) => `${summary}. Jetzt ${time}.`,
  scheduleMood: "Stimmung planen",
  makeMoodFirst: "Erstelle zuerst eine Stimmung",
  isFree: (span) => `${span} ist frei`,
  dayIsFull: "Der Tag ist voll",
  scheduleNote:
    "Jede startet zu ihrem Beginn, wenn eines der Lichter des Raums an ist. Dazwischen bleiben die Lichter, wie sie sind.",
  span: (start, end, overnight) =>
    overnight ? `${start} bis ${end}, über Nacht` : `${start} bis ${end}`,
  nextDay: (time) => `${time}, am nächsten Tag`,
  length: (hours, minutes) =>
    [
      hours > 0 && `${hours} ${hours === 1 ? "Stunde" : "Stunden"}`,
      minutes > 0 && `${minutes} Minuten`,
    ]
      .filter(Boolean)
      .join(" "),
  today: (time) => `heute um ${time}`,
  yesterday: (time) => `gestern um ${time}`,
  onDay: (day) => `am ${day}`,

  turningOn: "Lichter einschalten",
  followSchedule: "Dem Zeitplan folgen",
  followScheduleLine: "Oder die Lichter, die an waren",
  asTheyWere: "Genau wie vorher",
  asTheyWereLine: "Auch während einer geplanten Stimmung",
  bringsMood: (mood, end) =>
    `Schaltest du die Lichter jetzt ein, kommt ${mood} bis ${end}.`,
  bringsEachLight:
    "Schaltest du die Lichter jetzt ein, geht jedes Licht so an, wie es sich selbst merkt.",
  bringsBackAsTheyWere: (lights, when) =>
    `Schaltest du die Lichter jetzt ein, kommen ${lights} so zurück, wie sie ${when} waren.`,
  bringsBackThatWereOn: (lights, when) =>
    `Schaltest du die Lichter jetzt ein, kommen ${lights} zurück, die Lichter, die ${when} an waren.`,

  scheduledMood: "Geplante Stimmung",
  when: "Wann",
  everyDayIn: (room) => `Jeden Tag, in ${room}`,
  from: "Von",
  to: "Bis",
  taken: "Belegt",
  mood: "Stimmung",
  scheduledHereOnly: "Nur hier geplant",
  notScheduled: "Nicht geplant",
  comesOn: (start, mood) =>
    `Um ${start} startet ${mood}, wenn eines der Lichter des Raums an ist.`,
  untilBrings: (end, mood) =>
    `Bis ${end} bringt das Einschalten der Lichter des Raums ${mood}.`,
  takeOff: (mood) =>
    mood ? `${mood} aus dem Zeitplan nehmen?` : "Aus dem Zeitplan nehmen?",
  remove: "Entfernen",
  removeFromSchedule: "Aus dem Zeitplan entfernen",
  scheduleSaveFailed:
    "Ob der Zeitplan gesichert wurde, ließ sich nicht bestätigen",
  scheduleRemoveFailed:
    "Ob diese Zeit entfernt wurde, ließ sich nicht bestätigen",
  checkSchedule:
    "Schließe die App und öffne sie wieder, um den Zeitplan des Raums zu prüfen, bevor du es noch einmal versuchst.",
  checkScheduleNow:
    "Schließe die App und öffne sie wieder, um den Zeitplan des Raums zu prüfen.",

  motion: "Bewegung",
  turnOnWithMotion: "Lichter bei Bewegung einschalten",
  onlyDarkerThan: "Nur wenn es dunkler ist als",
  anyLightLevel: "Jede Helligkeit",
  turnOffWithNoMotion: "Lichter ohne Bewegung ausschalten",
  afterNoMotionFor: "Ohne Bewegung seit",
  asksMotion:
    "Die App fragt, ob sie Bewegung sehen darf, wenn du das einschaltest",
  asksLightLevel:
    "Die App fragt, ob sie die Helligkeit sehen darf, wenn du eine wählst",
  seesSensorsOnceOn:
    "Sobald einer dieser Schalter an ist, sieht die App deine Bewegungssensoren.",
  minutes: (minutes) => (minutes === 60 ? "1 Stunde" : `${minutes} Minuten`),
  noMotionSensor: (room) => `${room} hat keinen Bewegungssensor`,
  whenEveryLightOff: (room) => `Wenn jedes Licht in ${room} aus ist`,
  everyLightIn: (room) => `Jedes Licht in ${room}, egal wie es anging`,
  readsNoLevel: (sensors) =>
    sensors > 1
      ? "Die Bewegungssensoren messen keine Helligkeit"
      : "Der Bewegungssensor misst keine Helligkeit",
  readsNow: (room, level) => `${room} misst gerade ${level}`,
  noReading: (sensors) =>
    sensors > 1
      ? "Kein Messwert, solange sie offline sind"
      : "Kein Messwert, solange er offline ist",
  waitingForReading: "Wartet auf einen Messwert",
  addSensor: (room) =>
    `Um sie zu nutzen, füge ${room} in den Einstellungen einen Bewegungssensor hinzu.`,
  onlySomeSee: (offline, offlineCount, seeing, seeingCount) =>
    `${offline} ${sensorsAre(offlineCount)} offline, daher ${seeingCount === 1 ? "erkennt" : "erkennen"} nur ${seeing} Bewegung, ${untilBack(offlineCount)}.`,
  noneSee: (offline, count, to) =>
    `${offline} ${sensorsAre(count)} offline, daher kann Bewegung die Lichter nicht ${to === "on" ? "einschalten" : to === "off" ? "ausschalten" : "ein- oder ausschalten"}, ${untilBack(count)}.`,
  severalSensors: (count) =>
    count === 2
      ? "Mit zwei Sensoren gibt es Bewegung, sobald einer sie erkennt, und keine mehr, wenn beide so lange ruhig waren."
      : `Mit ${count} Sensoren gibt es Bewegung, sobald einer sie erkennt, und keine mehr, wenn alle so lange ruhig waren.`,
  oneSensor: (room) =>
    `Bei Bewegung gehen die Lichter so an, wie das Einschalten von ${room} sie bringt. Das läuft als zwei Automationen des Zuhauses, die du nur hier änderst.`,

  whatPressesDo: "Was ihre Tastendrücke tun",
  pressesNeed: (seePresses) =>
    seePresses
      ? "Um mit dieser Fernbedienung eine Stimmung zu starten oder Lichter zu schalten, muss die App ihre Tastendrücke sehen."
      : "Um mit dieser Fernbedienung eine Stimmung zu starten oder Lichter zu schalten, muss die App die Automationen sichern, die ihre Tastendrücke ausführen.",
  choosePresses: "Tastendrücke wählen",
  heard: (press, button) =>
    button
      ? `Das war „${button}, ${String(press).toLowerCase()}“`
      : `Das war „${press}“`,
  pressAButton: "Drücke eine Taste auf der Fernbedienung",
  chooseItBelow: "Wähle ihn unten aus oder drücke einen anderen.",
  switchNothing: "Während du wählst, schalten ihre Tastendrücke nichts.",
  stop: "Stopp",
  whenPressed: "Wenn sie gedrückt wird",
  findAPress: "Druck finden",
  notSure:
    "Nicht sicher, welcher welcher ist? Drücke ihn auf der Fernbedienung.",
  justPressed: "Gerade gedrückt",
  chooseOnItsPage: "Wähle auf seiner Seite, was der Druck mit ihnen tut",
  pressesDidntLoad: {
    title: "Ihre Tastendrücke wurden nicht geladen",
    reason: "Schließe ihre Details und öffne sie wieder.",
  },
  listeningDidntStop: {
    title: "Das Zuhören hat nicht aufgehört",
    reason: "Wähle noch einmal Stopp.",
  },
  findDidntFinish: {
    title: "„Druck finden“ wurde nicht beendet",
    reason: "Wähle „Druck finden“, um es noch einmal zu versuchen.",
  },
  pressNotConfirmed: {
    title: "Die Änderung an diesem Druck ließ sich nicht bestätigen",
    reason:
      "Schließe die Gerätedetails und öffne sie wieder, um zu prüfen, was dieser Druck tut.",
  },
  nothing: "Nichts",
  whichLights: "Welche Lichter",
  someLights: "Einige Lichter",
  allLights: "Alle Lichter",
  itsRoom: "Ihr Raum",
  itsFloor: "Ihre Etage",
  noRoom: "Kein Raum",
  selectAll: "Alle auswählen",
  deselectAll: "Alle abwählen",
  chooseALight: "Wähle mindestens ein Licht.",
  cantDimLeftAlone:
    " Lichter, die sich nicht dimmen lassen, bleiben, wie sie sind, wenn ein Druck sie heller oder dunkler macht.",
  cantDim: (now) => `${now} · Nicht dimmbar`,
  onAt: (level) => `Ein · ${level}`,
  verbs: {
    on: "Ein",
    toggle: "Ein oder aus",
    off: "Aus",
    brighter: "Heller",
    dimmer: "Dunkler",
    brightenWhileHeld: "Beim Halten heller",
    dimWhileHeld: "Beim Halten dunkler",
    brightenOrDimWhileHeld: "Beim Halten heller oder dunkler",
  },
  holdNote:
    "Heller beginnt bei ausgeschaltetem Licht. Dunkler hält bei der niedrigsten Stufe an und schaltet ein Licht nie aus. Heller oder dunkler wechselt sich ab: Jedes Halten geht in die andere Richtung.",
  pressNote:
    "Heller beginnt bei ausgeschaltetem Licht. Dunkler hält bei der niedrigsten Stufe an und schaltet ein Licht nie aus.",
  everyLight: "alle Lichter",
  placeLights: (place) => `die Lichter in ${place}`,
  itsLights: "ihre Lichter",
  countedLights: (count) => `${count} Lichter`,
  doing: {
    on: (lights) => `${lights} einschalten`,
    toggle: (lights) => `${lights} ein- oder ausschalten`,
    off: (lights) => `${lights} ausschalten`,
    brighter: (lights) => `${lights} heller machen`,
    dimmer: (lights) => `${lights} dunkler machen`,
    brightenWhileHeld: (lights) => `${lights} beim Halten heller machen`,
    dimWhileHeld: (lights) => `${lights} beim Halten dunkler machen`,
    brightenOrDimWhileHeld: (lights) =>
      `${lights} beim Halten heller oder dunkler machen`,
  },
  defaultsNothing: "Tastendrücke, die du nicht festgelegt hast, tun nichts.",
  defaultsDimmer: (room) =>
    `Tastendrücke, die du nicht festgelegt hast, dienen als Dimmer für ${room || "den Raum"}.`,
  defaultsSwitch: (room, holds) => {
    const lights = room ? `die Lichter in ${room}` : "die Lichter des Raums";
    return holds
      ? `Tastendrücke, die du nicht festgelegt hast, schalten ${lights} ein oder aus, und Halten macht sie heller oder dunkler.`
      : `Tastendrücke, die du nicht festgelegt hast, schalten ${lights} ein oder aus.`;
  },

  workflowNames: {
    otherPresses: (remote) => `${remote}: nicht festgelegte Tastendrücke`,
    lightsOnWithMotion: (room) => `${room}: Licht an bei Bewegung`,
    lightsOffWithNoMotion: (room) => `${room}: Licht aus ohne Bewegung`,
  },
};
