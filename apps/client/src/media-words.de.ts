import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import { durationText } from "./device-history-data";
import { historyWords } from "./device-history-words";
import type { en } from "./media-words.en";

// What media players say in German.

const duration = (seconds: number) => durationText("de", seconds);
const history = historyWords.de;

export const de: Words<typeof en> = {
  notResponding: "Reagiert nicht",
  notPlaying: "Keine Wiedergabe",
  off: "Aus",
  on: "Ein",
  playing: "Läuft",
  paused: "Pausiert",
  loading: "Wird geladen",
  playingWhat: (what) => `Läuft · ${what}`,
  pausedWhat: (what) => `Pausiert · ${what}`,
  loadingWhat: (what) => `Wird geladen · ${what}`,
  onWith: (app) => `Ein · ${app}`,
  types: {
    tv: "Fernseher",
    speaker: "Lautsprecher",
    "smart-speaker": "Smarte Lautsprecher",
    "media-player": "Mediaplayer",
  },
  countPlaying: (count) =>
    plural("de", count, { one: "# läuft", other: "# laufen" }),

  seasonEpisode: (season, episode) =>
    `Staffel ${number("de", season)}, Folge ${number("de", episode)}`,
  whereIs: (name) => `Wiedergabeposition von ${name}`,
  positionOf: (at, length) => `${at} von ${length}`,
  live: "Live",
  previous: "Zurück",
  next: "Weiter",
  play: (name) => `${name} abspielen`,
  pause: (name) => `${name} pausieren`,
  notTakenNow: (app) => `${app} unterstützt das gerade nicht.`,
  didntSkipBack: (name) => `${name} ist nicht zurückgesprungen.`,
  didntSkipForward: (name) => `${name} ist nicht weitergesprungen.`,
  didntPlay: (name) => `${name} hat die Wiedergabe nicht gestartet.`,
  didntPause: (name) => `${name} hat nicht pausiert.`,

  turnOn: (name) => `${name} einschalten`,
  turnOff: (name) => `${name} ausschalten`,
  volumeOf: (name) => `Lautstärke von ${name}`,
  volumeUp: "Lauter",
  volumeDown: "Leiser",
  level: (level) => number("de", level, { style: "unit", unit: "percent" }),
  mute: (name) => `${name} stummschalten`,
  didntTurnOn: (name) => `${name} wurde nicht eingeschaltet.`,
  didntTurnOff: (name) => `${name} wurde nicht ausgeschaltet.`,
  wasntMuted: (name) => `${name} wurde nicht stummgeschaltet.`,
  wasntUnmuted: (name) =>
    `Der Ton von ${name} wurde nicht wieder eingeschaltet.`,
  volumeNotUp: (name) => `Die Lautstärke von ${name} wurde nicht erhöht.`,
  volumeNotDown: (name) => `Die Lautstärke von ${name} wurde nicht verringert.`,
  volumeNotChanged: (name) =>
    `Die Lautstärke von ${name} wurde nicht geändert.`,
  muteMicrophones: (name) => `Mikrofone von ${name} stummschalten`,
  microphonesNotMuted: (name) =>
    `Die Mikrofone von ${name} wurden nicht stummgeschaltet.`,
  microphonesNotUnmuted: (name) =>
    `Die Mikrofone von ${name} wurden nicht wieder eingeschaltet.`,

  band: "Wiedergabe in den letzten 24 Stunden",
  eachDay: "Wie lange pro Tag abgespielt",
  nothingPlayed: "Nichts abgespielt",
  playedFor: (duration) => `${duration} abgespielt`,
  played: (seconds) => `${history.durationAlone(seconds)} abgespielt`,
  nothingPlayedSince: (time) => `Seit ${time} nichts abgespielt`,
  offlineSince: (time) => `Seit ${time} offline`,
  offlineWholeTime: "Die ganze Zeit offline",
  onFor: (seconds) => `${history.durationAlone(seconds)} eingeschaltet`,
  offSince: (time) => `Seit ${time} aus`,
  offWholeTime: "Die ganze Zeit aus",
  playingSince: (time) => `Läuft seit ${time}`,
  playingWholeTime: "Läuft die ganze Zeit",
  lastPlayed: (times) => `Zuletzt abgespielt ${times}`,
  lastPlayedOn: (day) => `Zuletzt am ${day} abgespielt`,
  playedADay: (seconds) =>
    Math.round(seconds / 60) < 1
      ? "Pro Tag weniger als eine Minute abgespielt"
      : `Pro Tag etwa ${duration(seconds)} abgespielt`,
  playedToday: (seconds) => `Heute ${duration(seconds)} abgespielt`,
  nothingPlayedWeek: {
    allWeek: "Die ganze Woche nichts abgespielt",
    today: "Heute nichts abgespielt",
    since: (day) => `Seit ${day} nichts abgespielt`,
  },
};
