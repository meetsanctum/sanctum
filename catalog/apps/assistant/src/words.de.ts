import type { RequestHow } from "@meetsanctum/app-sdk";
import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./words.en.js";

// What the Assistant shows in German.

export const replyWords = {
  whichRoom: (how: RequestHow) =>
    how === "spoken" ? "Welcher Raum? Sag den Raum mit dazu." : "Welcher Raum?",
  whichMoodRoom: (mood: string, how: RequestHow) =>
    `Welcher Raum? Mehrere haben die Stimmung „${mood}“.${how === "spoken" ? " Sag den Raum mit dazu." : ""}`,
  stoppedAfter: {
    model: {
      changed:
        "Das KI-Modell hat mittendrin aufgehört. Geändert hatte es schon",
      something:
        "Das KI-Modell hat mittendrin aufgehört. Es hatte schon etwas geändert.",
    },
    time: {
      changed:
        "Das hat zu lange gedauert, darum habe ich aufgehört. Geändert hatte ich schon",
      something:
        "Das hat zu lange gedauert, darum habe ich aufgehört. Ich hatte schon etwas geändert.",
    },
    and: "und",
    more: (count: number) => `${count} weitere`,
  },
};

export const de: Words<typeof en> = {
  name: "Assistent",
  summary: "Steuert das Licht per Sprache oder getippter Anfrage.",
  controlReason: "Um dein Licht zu steuern, wenn du darum bittest.",
  modelsReason:
    "Für mehr als einfache Befehle, anhand deiner Frage und der Namen im Zuhause.",
  speakersReason: "Um deine smarten Lautsprecher auf seiner Seite zu zeigen.",
  placesReason: "Um zu zeigen, in welchem Raum jeder smarte Lautsprecher ist.",
  modelAction: "Das KI-Modell, das er fragt",

  languageNames: { en: "Englisch", de: "Deutsch" },
  quote: { open: "„", close: "“" },

  setup: "Einrichtung",
  setUp: "Einrichten",
  tryFirst: "Probier deinen ersten Befehl aus",
  tryIt: "Probier es aus",
  done: "Fertig",
  smartSpeakers: "Smarte Lautsprecher",
  yourSpeakers: "Deine smarten Lautsprecher",
  addSpeaker: "Smarten Lautsprecher hinzufügen",
  noSpeaker: "Noch kein smarter Lautsprecher",
  language: "Sprache",
  whatToSay: "Was du sagen kannst",

  ready: (language) => `Bereit auf ${language}`,
  moodsLeftOut:
    "Stimmungen lassen sich nicht per Sprache nutzen: zu viele Namen.",
  assignSpeakerRoom:
    "Weise einem smarten Lautsprecher einen Raum zu, um einen Befehl auszuprobieren.",
  try: "Probier",
  atSpeakerIn: (room) => ` an einem Lautsprecher im Raum ${room}`,
  wakeWordIn: (room) =>
    `Sag an einem Lautsprecher im Raum ${room} zuerst sein Aktivierungswort.`,
  wakeWord: "Sag zuerst das Aktivierungswort deines Lautsprechers.",

  muted: {
    title: "Mikrofone aus",
    help: "Alle smarten Lautsprecher, die online sind, sind stummgeschaltet. Schalte ihre Mikrofone auf der Seite eines Lautsprechers ein.",
  },
  hearing: {
    noSentences: {
      title: "Er spricht diese Sprache nicht",
      help: "Wähle unten eine andere Sprache.",
    },
    noNames: {
      title: "Füge zuerst einen Raum oder ein Licht hinzu",
      help: "Er lernt die Namen deiner Räume und Lichter und hört zu, sobald es einen gibt.",
    },
    tooManyNames: {
      title: "Zu viele Namen zum Lernen",
      help: "Dein Zuhause hat mehr Räume und Lichter, als die Spracherkennung lernen kann.",
    },
    memory: {
      title: "Nicht genug Speicher für die Spracherkennung",
      help: "Die Spracherkennung braucht mehr freien Speicher. Sie versucht es von selbst erneut.",
    },
    unavailable: {
      title: "Die Spracherkennung funktioniert nicht",
      help: "Die Spracherkennung versucht es von selbst erneut.",
    },
    noSpeaker: {
      title: "Noch kein smarter Lautsprecher",
      help: "Mit dem Assistenten sprichst du über einen smarten Lautsprecher. Füge einen hinzu, dann erscheint er hier.",
    },
    ready: {
      title: "Steuere dein Zuhause mit deiner Stimme",
      help: "Sag das Aktivierungswort deines Lautsprechers und dann, was du möchtest.",
    },
    downloading: (language) =>
      `Spracherkennung für ${language} wird heruntergeladen`,
    learning: "Er lernt deine Räume und Lichter",
    switching: (language) => `Wechsel zu ${language}`,
    keepsWorking: (language) => `${language} funktioniert bis dahin weiter.`,
    gettingReady: "Bereitet sich auf das Zuhören vor",
    stillSpeak: (language) => `Du kannst weiter ${language} sprechen.`,
    takesMinutes:
      "Das dauert ein paar Minuten. Bis dahin reagieren deine smarten Lautsprecher nicht.",
  },

  examples: {
    speakersRoom: "Das Licht im Raum des Lautsprechers",
    anyRoom: "Jeder Raum und jede Etage, mit ihrem Namen",
    brighter: (brighter, dimmer) => [
      "Oder ",
      { speech: brighter },
      " und ",
      { speech: dimmer },
    ],
    colour: (bright, blue) => [
      "Oder ",
      { speech: bright },
      " oder eine Farbe wie ",
      { speech: blue },
    ],
    mood: "Die Stimmung eines Raums, mit ihrem Namen",
  },

  speaker: {
    noRoom: "Kein Raum",
    offline: (where) => `${where} · Reagiert nicht · prüfe den Strom`,
    muted: (where) =>
      `${where} · Mikrofone aus · schalte sie auf seiner Seite ein`,
    unplaced: "Kein Raum · nenne den Raum, wenn du fragst",
  },

  model: {
    title: "KI-Modell",
    help: (undo) => [
      "Es beantwortet, was einfache Befehle nicht abdecken, mit den Namen deines Zuhauses und dem, was gerade am selben Gerät gesagt wurde. Es kann sich irren: Sag „",
      { speech: undo },
      "“, und es stellt zurück, was es geändert hat.",
    ],
    downHelp: (since) =>
      `Es antwortet seit ${since} nicht. Einfache Befehle funktionieren weiter.`,
    none: "Nur einfache Befehle",
    noneHelp: "Mit einem KI-Modell kann er auch alles andere beantworten.",
    choose: "Modell auswählen",
    example:
      "Alles andere geht an das KI-Modell und dauert ein paar Sekunden länger",
    exampleDown: "Alles andere braucht das KI-Modell, das nicht antwortet",
    exampleWithout: "Alles andere braucht ein KI-Modell",
    secondTry: (oneMoment) => [
      "Dann etwas, das die einfachen Befehle nicht abdecken. Das KI-Modell findet es heraus, daher dauert die Antwort ein paar Sekunden länger; nach fünf sagt der Lautsprecher „",
      { speech: oneMoment },
      "“.",
    ],
    firstTryHelp:
      "Ein einfacher Befehl wie dieser wird in deinem Zuhause beantwortet, in etwa einer Sekunde.",
    inHome: (name) => `${name} · bleibt in deinem Zuhause`,
    leavesHome: (name) => `${name} · was du fragst, verlässt dein Zuhause`,
  },

  loadFailed: {
    title: "Die Einstellungen des Assistenten wurden nicht geladen",
    help: "Der Assistent hat nicht geantwortet. Versuche es gleich noch einmal.",
    retry: "Erneut versuchen",
  },

  speech: {
    fallback: (language) =>
      `${language} ist für die Sprachausgabe nicht verfügbar, daher sprechen smarte Lautsprecher Englisch.`,
    follows:
      "Er hört und antwortet in der Sprache des Zuhauses. Ein Wechsel dauert ein paar Minuten.",
    change: "Im Haushalt ändern",
  },
};
