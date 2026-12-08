import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import { historyWords } from "./device-history-words";
import type { en } from "./thermostat-words.en";

// What thermostats say in German: der Thermostat, die Zieltemperatur.

export const de: Words<typeof en> = {
  heatingTo: (target) => `Heizt auf ${target}`,
  setTo: (target) => `Auf ${target} gestellt`,
  coolingTo: (target) => `Kühlt auf ${target}`,
  keeping: (range) => `Hält ${range}`,
  off: "Aus",
  withTemperature: (temperature, doing) => `${temperature} · ${doing}`,
  roomLineLabel: (name, temperature, doing) =>
    temperature === null
      ? `${name}, ${doing}`
      : `${name}, ${temperature}, ${doing}`,

  heating: "Heizt",
  cooling: "Kühlt",
  idle: "Im Leerlauf",
  on: "Ein",
  offline: "Offline",
  newTarget: "Ziel",
  target: "Zieltemperatur",
  dialHeating: (now, target) => `Jetzt ${now}, heizt auf ${target}`,
  dialCooling: (now, target) => `Jetzt ${now}, kühlt auf ${target}`,
  dialIdle: (now, target) => `Jetzt ${now}, auf ${target} gestellt`,
  dialKeeping: (now, range) => `Jetzt ${now}, hält ${range}`,
  dialOff: (now) => `Jetzt ${now}, Heizung aus`,
  dialOffAll: (now) => `Jetzt ${now}, aus`,
  dialTargetOnly: (doing) => doing,
  dialErrorHeating: (target) => `Sensorfehler, heizt auf ${target}`,
  dialErrorCooling: (target) => `Sensorfehler, kühlt auf ${target}`,
  dialErrorIdle: (target) => `Sensorfehler, auf ${target} gestellt`,
  dialErrorKeeping: (range) => `Sensorfehler, hält ${range}`,
  dialErrorOff: "Sensorfehler, Heizung aus",
  dialErrorOffAll: "Sensorfehler, aus",
  lower: (to) => `Zieltemperatur auf ${to} senken`,
  raise: (to) => `Zieltemperatur auf ${to} erhöhen`,

  heatBelow: "Heizen unter",
  coolAbove: "Kühlen über",
  heatBelowTarget: (target) => `Heizen unter ${target}`,
  coolAboveTarget: (target) => `Kühlen über ${target}`,
  dialHeatBelow: (now, target) => `Jetzt ${now}, heizen unter ${target}`,
  dialCoolAbove: (now, target) => `Jetzt ${now}, kühlen über ${target}`,
  lowerHeatBelow: (to) => `Heizgrenze auf ${to} senken`,
  raiseHeatBelow: (to) => `Heizgrenze auf ${to} erhöhen`,
  lowerCoolAbove: (to) => `Kühlgrenze auf ${to} senken`,
  raiseCoolAbove: (to) => `Kühlgrenze auf ${to} erhöhen`,
  lowerRange: (to) => `Bereich auf ${to} senken`,
  raiseRange: (to) => `Bereich auf ${to} erhöhen`,

  mode: "Modus",
  modes: { off: "Aus", heat: "Heizen", cool: "Kühlen", auto: "Auto" },
  didntSwitch: (name, mode) => `${name} hat nicht auf ${mode} umgeschaltet.`,

  turnOn: (name) => `${name} einschalten`,
  turnOff: (name) => `${name} ausschalten`,
  didntTurnOn: (name) => `${name} wurde nicht eingeschaltet.`,
  didntTurnOff: (name) => `${name} wurde nicht ausgeschaltet.`,
  didntSet: (name, target) => `${name} hat ${target} nicht übernommen.`,

  heated: (seconds) =>
    seconds > 0
      ? `${historyWords.de.durationAlone(seconds)} geheizt`
      : "Nicht geheizt",
  cooled: (seconds) =>
    seconds > 0
      ? `${historyWords.de.durationAlone(seconds)} gekühlt`
      : "Nicht gekühlt",
  heatingTarget: "Heizziel",
  coolingTarget: "Kühlziel",

  thermostats: "Thermostate",
  heatingCount: (count) =>
    plural("de", count, {
      one: "1 heizt",
      other: `${number("de", count)} heizen`,
    }),
  coolingCount: (count) =>
    plural("de", count, {
      one: "1 kühlt",
      other: `${number("de", count)} kühlen`,
    }),
  offCount: (count) => `${number("de", count)} aus`,
  notHeating: "Heizen nicht",
  unknownHeating: "Heizstatus unbekannt",
  unknownDoing: "Status unbekannt",
};
