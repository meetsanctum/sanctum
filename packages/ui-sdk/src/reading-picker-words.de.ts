import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./reading-picker-words.en";

// Was eine Auswahl von Messwerten auf Deutsch sagt.

const minuteMs = 60_000;

export const de: Words<typeof en> = {
  choose: "Auswählen…",
  cancel: "Abbrechen",
  search: "Suchen",
  noResults: (query) =>
    `Nichts passt zu „${query}“. Suche nach Name oder Raum.`,
  empty: "Noch gibt es nichts zur Auswahl.",
  checking: "Wird geprüft…",
  age: (ms) => {
    const minutes = Math.floor(ms / minuteMs);
    if (minutes < 1) return "Gerade eben";
    if (minutes < 60) return `vor ${minutes} Min.`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `vor ${hours} Std.`;
    const days = Math.floor(hours / 24);
    return days === 1 ? "vor 1 Tag" : `vor ${days} Tagen`;
  },
  outOfDate: (age) => (age ? `Veraltet · ${age}` : "Veraltet"),
  outOfDateSpoken: "veraltet",
  chosen: "ausgewählt",
  field: (label, parts) => `${label}: ${parts.join(", ")}`,
};
