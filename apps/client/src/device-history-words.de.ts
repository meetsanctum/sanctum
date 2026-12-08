import { number, type Words } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import { de as titles } from "./settings-title-words.de";
import type { en } from "./device-history-words.en";

// What a device's History says in German, and how long something lasted.

function durationFigure(seconds: number, precision: "exact" | "approximate") {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return undefined;
  if (minutes < 60) return `${minutes} Min.`;
  if (precision === "approximate") return `${Math.round(seconds / 3600)} Std.`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} Std.` : `${hours} Std. ${rest} Min.`;
}

function duration(seconds: number) {
  return durationFigure(seconds, "exact") ?? "unter einer Minute";
}

function durationAlone(seconds: number) {
  return durationFigure(seconds, "exact") ?? "Unter einer Minute";
}

const kWh = (amount: number) =>
  number("de", amount, {
    maximumFractionDigits: amount < 1 ? 2 : amount < 10 ? 1 : 0,
  });

function about(seconds: number) {
  const figure = durationFigure(seconds, "approximate");
  return figure === undefined ? "unter einer Minute" : `etwa ${figure}`;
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
  durationAlone,
  about,
  aboutADay: (seconds) => {
    const figure = durationFigure(seconds, "approximate");
    return figure === undefined
      ? "Unter einer Minute pro Tag"
      : `Etwa ${figure} pro Tag`;
  },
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
    aDay: (seconds) => `${durationAlone(seconds)} pro Tag`,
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
  energy: {
    title: "Energie",
    today: (amount) => `Heute ${kWh(amount)} kWh`,
    label: "Wie viel Energie es an jedem Tag verbraucht hat",
    amount: (amount) => `${kWh(amount)} kWh`,
  },
};
