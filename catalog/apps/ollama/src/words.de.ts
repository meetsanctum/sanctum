import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./words.en.js";

// What Ollama shows in German.

export const de: Words<typeof en> = {
  name: "Ollama",
  summary:
    "KI-Modelle, die lokal laufen, damit deine Fragen in deinem Zuhause bleiben.",
  reason:
    "Um deine Fragen zu beantworten, ohne dass sie dein Zuhause verlassen.",
  actions: {
    status: "Lokale Modelle",
    download: "Ein Modell herunterladen",
    stop: "Einen Download stoppen",
    remove: "Ein Modell entfernen",
  },

  didntLoad: "Die Seite von Ollama wurde nicht geladen",
  triesAgain: "Es wird gleich noch einmal versucht.",

  resources: "Systemressourcen",
  processor: (processor) => `Prozessor: ${processor}`,
  processorSlow: (processor) =>
    `Prozessor: ${processor}. Wahrscheinlich zu langsam: Eine offene Frage kann mehrere Minuten dauern.`,
  namedCores: (name, cores) => `${name}, ${cores} Kerne`,
  cores: (cores) => `${cores} Kerne`,
  memory: (total, room) =>
    `Arbeitsspeicher: ${total}, davon ${room} frei für Modelle`,
  storage: (free) => `Speicherplatz: ${free} frei`,
  slowHelp:
    "Für schnellere Antworten nutze Ollama auf einem Computer in deinem Zuhause oder einen KI-Anbieter, unter Einstellungen → KI-Modelle.",

  models: "Lokale Modelle",
  notAnswering:
    "Ollama antwortet nicht. Seine Modelle erscheinen hier, sobald es antwortet.",
  none: "Noch keine.",
  usesAbout: (memory) => `nutzt etwa ${memory} Arbeitsspeicher`,
  remove: "Entfernen",
  removeAsk: (name) =>
    `${name} entfernen? Es erneut herunterzuladen dauert eine Weile.`,
  keep: "Behalten",

  retry: "Erneut versuchen",
  cancel: "Abbrechen",
  stopDownload: "Download stoppen",
  downloadingNamed: (name) => `${name} wird heruntergeladen`,
  progress: {
    failed: (problem) => `Download fehlgeschlagen: ${problem}`,
    interrupted: "Der Download wurde unterbrochen",
    starting: "Der Download startet",
    downloading: "Wird heruntergeladen",
    lessThanAMinute: "noch weniger als eine Minute",
    aMinute: "noch etwa eine Minute",
    minutes: (minutes) => `noch etwa ${minutes} Minuten`,
  },

  refused: {
    remove: {
      title: (name) =>
        `Es ließ sich nicht bestätigen, dass ${name} entfernt wurde`,
      reason: "Prüfe die Liste der Modelle, bevor du es erneut versuchst.",
    },
    cancel: {
      title: (name) => `Der Download von ${name} wurde nicht abgebrochen`,
      reason: "Drück gleich noch einmal auf Abbrechen.",
    },
    stop: {
      title: (name) => `Der Download von ${name} wurde nicht gestoppt`,
      reason: "Drück gleich noch einmal auf Download stoppen.",
    },
    download: {
      title: (name) => `${name} wurde nicht heruntergeladen`,
      reason:
        "Ollama hat den Download nicht gestartet. Versuche es gleich noch einmal.",
    },
  },

  offered: "Ein Modell herunterladen",
  download: "Herunterladen",
  anyway: "Trotzdem herunterladen",
  anywaySlow: "Antworten von diesen Modellen werden langsam sein.",
  unchecked:
    "Arbeitsspeicher und Speicherplatz für Downloads ließen sich nicht prüfen.",
  allHere: "Alle hier angebotenen Modelle sind bereits heruntergeladen.",
  about:
    "Modelle, die gut mit den Werkzeugen deines Zuhauses umgehen. Der Kreis zeigt, wie viel des Arbeitsspeichers, der für Modelle frei ist, jedes braucht; eines, das nicht passt, bleibt aufgelistet, mit Herunterladen aus. Was du sie fragst, bleibt in deinem Zuhause.",
  free: (memory) => `${memory} Arbeitsspeicher frei für Modelle`,
  freeWithStorage: (memory, storage) =>
    `${memory} Arbeitsspeicher und ${storage} Speicherplatz frei für Modelle`,

  capacity: {
    of: (needed, room) => `${needed} von ${room}`,
    tight: "Knapp",
    tooLarge: "Zu groß",
    fitsMemory: (of) => `Nutzt ${of} Arbeitsspeicher`,
    usesMemory: (of) => `nutzt ${of} Arbeitsspeicher`,
    needsMemory: (of) => `braucht ${of} Arbeitsspeicher`,
    download: (size) => `${size} zum Herunterladen`,
    needsStorage: (of) => `braucht ${of} Speicherplatz`,
  },
  ring: {
    unknown: (name) => `${name}: Der freie Arbeitsspeicher ist nicht bekannt`,
    over: (name) =>
      `${name} braucht mehr Arbeitsspeicher, als für Modelle frei ist`,
    takes: (name, share) =>
      `${name} braucht ${share} des Arbeitsspeichers, der für Modelle frei ist`,
  },
};
