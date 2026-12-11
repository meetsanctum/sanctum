import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./sensor-words.en";

// What a sensor's detail says in German around its readings' charts.

export const de: Words<typeof en> = {
  nothingRead: "In den letzten 24 Stunden nichts gemessen",
  rangeOverDay: (range) => `${range} in den letzten 24 Stunden`,
  notCounting: (place) => `Zählt nicht für ${place}.`,
  changeInSettings: "In Einstellungen ändern",
};
