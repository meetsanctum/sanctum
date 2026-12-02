import type { Words } from "@meetsanctum/app-sdk/words";

import { percent as formatPercent } from "../percent";
import type { en } from "./words.en";

// What Sanctum's charts say of themselves in German.

export const de: Words<typeof en> = {
  now: "Jetzt",
  today: "Heute",
  notKnown: "Unbekannt",
  on: "Ein",
  off: "Aus",
  level: (percent) => formatPercent("de", percent),
  untilNow: (from) => `${from}–jetzt`,
  span: (from, to, what) => `${from} bis ${to}: ${what}`,
  overDay: (name) => `${name} in den letzten 24 Stunden`,
  brightnessOverDay: "Helligkeit in den letzten 24 Stunden",
  onAndOffOverDay: "Ein und aus in den letzten 24 Stunden",
  eachDay: (name) => `${name} pro Tag`,
  rangesEachDay: (name) => `${name}, Tiefst- und Höchstwert pro Tag`,
};
