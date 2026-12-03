import { number, type Words } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import { de as titles } from "./settings-title-words.de";
import type { en } from "./device-history-words.en";

// What a device's History says in German, and how long something lasted.

// A length of time inside a line: "5 Std. 20 Min.", "unter einer Minute".
function duration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "unter einer Minute";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} Min.`;
  return rest === 0 ? `${hours} Std.` : `${hours} Std. ${rest} Min.`;
}

function about(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "unter einer Minute";
  if (minutes < 60) return `etwa ${minutes} Min.`;
  return `etwa ${Math.round(seconds / 3600)} Std.`;
}

export const de: Words<typeof en> = {
  lastDay: "Letzte 24 Stunden",
  lastWeek: "Letzte 7 Tage",
  history: "Verlauf",
  notKept: `${productName} speichert den Verlauf dieses Geräts nicht. Du kannst das unter ${titles.settings} → ${titles.devices} ändern.`,
  cantRead: "Der Verlauf kann gerade nicht gelesen werden.",
  offline: "Offline",
  notKnown: "Unbekannt",
  notKnownYet: "Noch unbekannt",
  duration,
  durationAlone: (seconds) =>
    Math.round(seconds / 60) < 1 ? "Unter einer Minute" : duration(seconds),
  about,
  aboutADay: (seconds) =>
    Math.round(seconds / 60) < 1
      ? "Unter einer Minute pro Tag"
      : Math.round(seconds / 60) < 60
        ? `Etwa ${Math.round(seconds / 60)} Min. pro Tag`
        : `Etwa ${Math.round(seconds / 3600)} Std. pro Tag`,
  durationToday: (seconds) => `Heute ${duration(seconds)}`,
  untilNow: (from) => `${from}–jetzt`,
  span: {
    off: "Aus",
    on: "Ein",
    level: (percent) => number("de", percent / 100, { style: "percent" }),
  },
  day: {
    onFor: (seconds) => `${duration(seconds)} eingeschaltet`,
    offSince: (time) => `Aus seit ${time}`,
    offWholeTime: "Die ganze Zeit aus",
  },
  week: {
    aDay: (seconds) =>
      Math.round(seconds / 60) < 1
        ? "Unter einer Minute pro Tag"
        : `${duration(seconds)} pro Tag`,
    onToday: (seconds) => `Heute ${duration(seconds)} eingeschaltet`,
    offAllWeek: "Die ganze Woche aus",
    offToday: "Heute aus",
    offSince: (day) => `Aus seit ${day}`,
  },
  columns: {
    label: "Wie lange es an jedem Tag eingeschaltet war",
    none: "Aus",
    spoken: (duration) => `${duration} eingeschaltet`,
  },
};
