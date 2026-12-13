import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./outside-words.en";

// The outside temperature's row in Settings → Household, in German.

export const de: Words<typeof en> = {
  title: "Außentemperatur",
  hint: "Apps und der Assistent nutzen alle diesen einen Wert. Einen Sensor zu wählen, ändert nicht, was sein Raum zeigt.",
  weatherHeading: "Wetter",
  sensorsHeading: "Temperatursensoren",
  forecast: "Vorhersage für den Ort des Zuhauses",
  forecastDefault: "Vorhersage für den Ort des Zuhauses · Standard",
  forecastFor: (place) => `Vorhersage für ${place}`,
  forecastForDefault: (place) => `Vorhersage für ${place} · Standard`,
  needsLocation: "Wetter muss wissen, wo das Zuhause ist. Gib es oben an.",
  noRoom: "Kein Raum",
  none: "Keine",
  noneDetail: "Das Zuhause hat keine Außentemperatur.",
  noSensors: "Noch keine Temperatursensoren",
  outOfDate: (source, ago, value) =>
    `Veraltet. ${source} hat zuletzt ${ago} gemeldet. Bis wieder etwas kommt, behandeln Apps ${value} als veraltet.`,
  ago: (days) => (days === 1 ? "vor einem Tag" : `vor ${days} Tagen`),
  removed: (name) =>
    `${name} wurde entfernt, deshalb hat das Zuhause keine Außentemperatur. Wähle eine andere Quelle.`,
  keepHistory: "Verlauf speichern",
  keepHistoryHint:
    "Speichert den Wert von Wetter einmal pro Stunde für zwei Jahre, für Diagramme wie die von Energie.",
  history: "Verlauf",
  ownHistory: (name) => `${name} speichert einen eigenen Verlauf.`,
  sensorSettings: (name) => `Einstellungen von ${name}`,
  forgetTitle: "Verlauf der Außentemperatur nicht mehr speichern?",
  forgetAbout:
    "Das löscht die gespeicherten Außentemperaturen von Wetter. Diagramme in Apps beginnen wieder ab jetzt, wenn du es wieder einschaltest.",
  cancel: "Abbrechen",
  deleteHistory: "Verlauf löschen",
  notLoaded:
    "Die Einstellungen der Außentemperatur konnten nicht geladen werden",
  loadAgain: "Versuche es erneut, um die aktuellen Einstellungen zu laden.",
  retry: "Erneut versuchen",
  notSaved: "Die Außentemperatur wurde nicht gesichert",
};
