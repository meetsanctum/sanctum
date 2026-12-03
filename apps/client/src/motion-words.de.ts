import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import { historyWords } from "./device-history-words";
import type { en } from "./motion-words.en";

// What motion sensors say in German. Its settings speak of "der Sensor".

const history = historyWords.de;
const motionNow = "Bewegung erkannt";
const hint = `Wie lange der Sensor nach der letzten Bewegung noch „${motionNow}“ meldet.`;

export const de: Words<typeof en> = {
  motionNow,
  quiet: "Ruhig",
  quietForMinutes: (minutes) => `Seit ${number("de", minutes)} Min. ruhig`,
  quietSince: (when) => `Seit ${when} ruhig`,
  quietSinceYesterday: "Seit gestern ruhig",
  twoRooms: (first, second) => `${first} und ${second}`,
  rooms: (count) => plural("de", count, { one: "# Raum", other: "# Räume" }),

  offline: "Offline",
  waiting: "Wartet auf einen Messwert",
  band: "Bewegung in den letzten 24 Stunden",
  eachDay: "Wie lange es pro Tag Bewegung gab",
  noMotion: "Keine Bewegung",
  ofMotion: (duration) => `${duration} Bewegung`,
  noMotionInDay: "Keine Bewegung in den letzten 24 Stunden",
  motionSince: (seconds, since) =>
    `${history.durationAlone(seconds)} Bewegung, diesmal seit ${since}`,
  motionLast: (seconds, last) =>
    `${history.durationAlone(seconds)} Bewegung, zuletzt um ${last}`,
  motion: "Bewegung",
  noMotionWeek: {
    allWeek: "Die ganze Woche keine Bewegung",
    today: "Heute keine Bewegung",
    since: (day) => `Seit ${day} keine Bewegung`,
  },

  settings: "Bewegungseinstellungen",
  settingsAbout: (name) => `${name}. Jede Änderung wird sofort gesendet.`,
  sensitivity: "Empfindlichkeit",
  sensitivityHint:
    "Höher bemerkt kleinere Bewegungen, aus größerer Entfernung und auch Haustiere.",
  sensitivities: {
    low: "Niedrig",
    medium: "Mittel",
    high: "Hoch",
    very_high: "Sehr hoch",
    max: "Maximal",
  },
  clearAfter: "Keine Bewegung melden nach",
  clearAfterHint: `${hint} Automationen können länger warten.`,
  clearAfterHintAtLeast: (least) =>
    `${hint} Früher als nach ${least} kann er keine Bewegung melden.`,
  hours: (count) =>
    plural("de", count, { one: "# Stunde", other: "# Stunden" }),
  minutes: (count) =>
    plural("de", count, { one: "# Minute", other: "# Minuten" }),
  seconds: (count) =>
    plural("de", count, { one: "# Sekunde", other: "# Sekunden" }),
  notKnown: "Unbekannt",
  indicator: "Bei Bewegung blinken",
  indicatorHint: "Sein Licht blinkt bei jeder erkannten Bewegung.",
  done: "Fertig",
  tryAgain: "Erneut versuchen",
  sending: "Wird gesendet …",
  waitingToWake:
    "Wartet, bis der Sensor aufwacht. Drück seine Taste, um die Änderung jetzt zu senden.",
  sensitivitySet: (level) => `Empfindlichkeit auf ${level} gestellt.`,
  clearAfterSet: (after) =>
    `Der Sensor meldet nach ${after} keine Bewegung mehr.`,
  blinks: "Der Sensor blinkt bei Bewegung.",
  noLongerBlinks: "Der Sensor blinkt nicht mehr bei Bewegung.",
  notTaken: (asked) => `Der Sensor hat ${asked} nicht übernommen.`,
  notTakenStays: (asked, was) =>
    `Der Sensor hat ${asked} nicht übernommen und bleibt bei ${was}.`,
  didntStartBlinking:
    "Der Sensor hat das Blinken bei Bewegung nicht eingeschaltet.",
  didntStopBlinking:
    "Der Sensor hat das Blinken bei Bewegung nicht ausgeschaltet.",
  pressThenTryAgain: "Drück seine Taste und versuch es dann noch einmal.",
  appNotRunning: (app) => `${app} läuft nicht.`,
  itsAppNotRunning: "Seine App läuft nicht.",
  cantTake: "Das kann der Sensor nicht übernehmen.",
  didntAnswer: "Der Sensor hat nicht geantwortet.",
};
