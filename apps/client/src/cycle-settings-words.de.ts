import { number, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./cycle-settings-words.en";

// What a machine's Running and finished settings say in German.

const watts = (value: number) =>
  `${number("de", value, { maximumFractionDigits: value < 10 ? 1 : 0 })} W`;

export const de: Words<typeof en> = {
  title: "Läuft und fertig",
  about: (name) => `Wann ${name} als laufend und als fertig gilt.`,
  drawsNow: (value) => `Verbraucht gerade ${watts(value)}.`,
  startWatts: "Läuft über",
  startHint: "Es gilt als laufend nach einer Minute darüber.",
  finishWatts: "Fertig unter",
  finishHint: "Halte den Wert über dem, was es im Leerlauf verbraucht.",
  finishLearnt: "Etwas über dem eingestellt, was es im Leerlauf verbraucht.",
  finishForMs: "Fertig nach",
  finishForHint:
    "Wie lange es darunter bleibt, bevor es als fertig gilt. Länger als jede Pause im Programm.",
  watts,
  minutes: (minutes) => `${number("de", minutes)} Min.`,
  useDefaults: "Standardwerte verwenden",
  done: "Fertig",
  sending: "Wird gesendet …",
  set: (setting, value) => `${setting}: ${value}`,
  defaultsSet: "Wieder die eigenen Standardwerte",
};
