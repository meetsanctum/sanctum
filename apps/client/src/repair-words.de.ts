import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./repair-words.en";

// What repairing a device says in German, and a driver's question's field.

export const de: Words<typeof en> = {
  title: (name) => `${name} reparieren`,
  notRepaired: (name) => `${name} wurde nicht repariert`,
  cancel: "Abbrechen",
  repair: "Reparieren",
  repairing: "Wird repariert …",
  checking: "Wird geprüft …",
  asking: "Wird gefragt …",
  continue: "Weiter",
  notRunning: (app) =>
    `${app ?? "Seine App"} läuft nicht und kann es deshalb gerade nicht reparieren.`,
  noTimelyAnswer: (app) =>
    `${app ?? "Seine App"} hat nicht rechtzeitig geantwortet. Versuch es gleich noch einmal.`,
  notNeeded: "Es muss nicht mehr repariert werden.",
  appFailed: (app) =>
    `${app ?? "Seine App"} hatte ein Problem. Versuch es gleich noch einmal.`,
  tooMany:
    "Gerade werden zu viele Geräte gleichzeitig hinzugefügt oder repariert. Versuch es in ein paar Minuten noch einmal.",
  timeUp: "Die Zeit für diesen Code ist abgelaufen.",
  remaining: (seconds) => `Noch ${seconds} s`,
};
