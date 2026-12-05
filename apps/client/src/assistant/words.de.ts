import type { Words } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";
import type { en } from "./words.en";

// What the chat with the Assistant says in German, in the glossary's terms.

export const de: Words<typeof en> = {
  ask: "Frag den Assistenten",
  field: "Frag den Assistenten",
  send: "Senden",
  stop: "Stoppen",
  conversation: "Konversation",
  working: "Wird erledigt",
  asking: (model) => `${model} wird gefragt`,
  ended: {
    done: "Keine Antwort",
    taken_over: "Gestoppt",
    stopped: "Gestoppt",
    timed_out: "Gestoppt, weil es zu lange gedauert hat",
    unavailable: "Der Assistent läuft gerade nicht.",
    limited: "Gerade sind es zu viele Anfragen.",
    failed: "Der Assistent konnte darauf nicht antworten.",
  },
  notSent:
    "Das wurde nicht gesendet. Prüfe die Verbindung und versuche es noch einmal.",
  noModel: {
    title: "Füge ein KI-Modell hinzu, um den Assistenten alles zu fragen.",
    detail: `Schnellbefehle gehen auch ohne, etwa „Schalte das Office Licht aus“. Ein Modell kann lokal laufen, auf ${productName} oder einem Computer bei dir zu Hause, oder in der Cloud bei einem KI-Anbieter.`,
    add: "KI-Modell hinzufügen",
  },
  model: {
    button: (model) => `KI-Modell für diese Konversation: ${model}`,
    menu: "KI-Modell für diese Konversation",
    home: "Modell des Zuhauses",
    ollamaOn: (where) => `Ollama auf ${where}`,
    settings: "KI-Modelle in den Einstellungen …",
    staysLocal: "Frühere Nachrichten bleiben lokal",
  },
  examples: {
    label: "Beispiele",
    lightsOff: (room) => `Schalte das Licht im Raum ${room} aus`,
    cosy: (room) => `Mach es im Raum ${room} gemütlich`,
    shut: (device) => `Ist ${device} geschlossen?`,
  },
  conversations: {
    title: "Konversationen",
    show: "Konversationen einblenden",
    hide: "Konversationen ausblenden",
    new: "Neu",
    newLabel: "Neue Konversation",
    today: "Heute",
    yesterday: "Gestern",
    earlier: "Früher",
    archived: "Archiv",
    back: "Konversationen",
    settings: "Einstellungen",
    none: "Noch keine Konversationen",
    noneArchived: "Nichts im Archiv",
    more: (title) => `Mehr zu ${title}`,
    archive: "Archivieren",
    unarchive: "Aus dem Archiv holen",
    delete: "Löschen …",
    deleteAsk: {
      title: "Diese Konversation löschen?",
      description: (title) =>
        `„${title}“ und alles darin Gesagte werden für alle im Zuhause gelöscht. Das lässt sich nicht rückgängig machen.`,
      confirm: "Löschen",
      failed: "Die Konversation wurde nicht gelöscht. Versuche es noch einmal.",
    },
    cancel: "Abbrechen",
    listFailed: "Die Konversationen konnten nicht geladen werden.",
    openFailed:
      "Diese Konversation konnte nicht geöffnet werden. Versuche es noch einmal.",
    changeFailed: "Das hat nicht geklappt. Versuche es noch einmal.",
  },
};
