import type { Words } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";
import type { en } from "./words.en";

// What the chat with the Assistant says in German, in the glossary's terms.

export const de: Words<typeof en> = {
  ask: "Frag den Assistenten",
  field: "Frag den Assistenten",
  send: "Senden",
  stop: "Stoppen",
  conversation: "Gespräch",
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
};
