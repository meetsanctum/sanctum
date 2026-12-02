import {
  replyTextMaxLength,
  type AiToolRefusal,
  type SpeechLanguage,
} from "@meetsanctum/app-sdk";
import { plural } from "@meetsanctum/app-sdk/words";

import { deColourNames, type Look } from "./sentences.js";
import { agentsPage } from "./tools.js";

// What the Assistant answers, in each language: short, since a smart speaker
// says it, and naming what changed by the home's own names. The names keep
// the household's spelling and take no article, as a room's name may not
// fit one ("Lena's Room").

/** What a reply is about: a room's or floor's lights, one light or all. */
export type Subject =
  | { kind: "place"; name: string }
  | { kind: "light"; name: string }
  | { kind: "home" };

/** What happened to the lights, or what they already are. */
export type LightsState =
  | { is: "on" | "off" | "brighter" | "dimmer" }
  | { is: "at"; percent: number }
  | { is: "look"; look: Look };

type RestoreIssue = "changed" | "offline" | "uncertain" | "limited" | "failed";

type ColourWarning = {
  minimumLength: number;
  appendTo(summary: string): string;
};

export type Replies = {
  changed(subject: Subject, state: LightsState): string;
  already(subject: Subject, state: LightsState): string;
  roomRules(state: LightsState, already: boolean): string;
  /** Dimmer leaves lights that are off alone. */
  allOff(subject: Subject): string;
  noLights(subject: Subject): string;
  notAnswering(subject: Subject): string;
  /** A colour, where no light can show one. */
  noColour(subject: Subject): string;
  /** A notice about the lights a colour left as they were. */
  cannotShowColour(names: readonly string[]): ColourWarning;
  missedLights(
    summary: string,
    names: readonly string[],
    allOffline: boolean,
    reserved?: number,
  ): string;
  nothingChanged: string;
  putBack: string;
  somePutBack: string;
  nothingPutBack: string;
  restoreIssues: Record<RestoreIssue, string>;
  /**
   * Nothing put back since every light was changed after: by the app
   * named, or else by someone, a switch or the light itself.
   */
  changedSince(by: string | null, lights: number): string;
  cannotPutBack: string;
  /** A mood that ran, by its name and its room's. */
  moodSet(mood: string, room: string): string;
  /** No mood of that name where it was asked for. */
  noSuchMood(mood: string, room: string | null): string;
  duplicateMood(mood: string, room: string | null): string;
  /** Several rooms have a mood of that name, and none was said. */
  whichMoodRoom(mood: string): string;
  noTimers: string;
  /** Spoken words it can't act on yet, said back as it heard them. */
  heardButCantHelp(heard: string): string;
  /** Typed words it can't act on yet. */
  cantHelpYet: string;
  notInARoom: string;
  whichRoom: string;
  whichNamed(kind: "room" | "floor" | "light", name: string): string;
  notAllowed: string;
  /** A tool's refusal, by its code. */
  refused(refusal: AiToolRefusal): string;
  /**
   * `run` refused a mood for what's switched off, saying where it's
   * switched on, with the app's settings by its name.
   */
  cannotRunMood(refusal: SwitchRefusal, appName: string): string;
};

/** A refusal of what's switched off, which says where it's switched on. */
export type SwitchRefusal = Extract<
  AiToolRefusal,
  { code: "areas_off" | "offer_off" | "offer_needs" }
>;

export const isSwitchRefusal = (
  refusal: AiToolRefusal,
): refusal is SwitchRefusal =>
  refusal.code === "areas_off" ||
  refusal.code === "offer_off" ||
  refusal.code === "offer_needs";

// Where what's off is switched on: Settings' page for AI agents for the
// core's areas, the app's settings for its own items, or both. Null when
// what it needs isn't there at all.
function switchesFor(refusal: SwitchRefusal) {
  if (refusal.code === "areas_off") return "agents";
  if (refusal.code === "offer_off") return "app";
  if (refusal.areas.length > 0) {
    return refusal.items.length > 0 ? "both" : "agents";
  }
  return refusal.items.length > 0 ? "app" : null;
}

const list = (names: readonly string[], and: string) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} ${and} ${names.at(-1)}`;

function withNames(
  summary: string,
  names: readonly string[],
  and: string,
  more: (count: number) => string,
  ending: string,
  reserved = 0,
) {
  const limit =
    replyTextMaxLength - reserved - summary.length - 1 - ending.length;
  const full = list(names, and);
  if (full.length <= limit) return `${summary} ${full}${ending}`;

  const shown: string[] = [];
  let length = 0;
  for (const name of names) {
    const count = names.length - shown.length - 1;
    if (length + name.length + and.length + 2 + more(count).length > limit)
      break;
    shown.push(name);
    length += name.length + 2; // Each earlier name also takes a comma and space.
  }
  const shortened = list([...shown, more(names.length - shown.length)], and);
  return `${summary} ${shortened}${ending}`;
}

function colourWarning(
  names: readonly string[],
  and: string,
  more: (count: number) => string,
  ending: string,
): ColourWarning {
  return {
    minimumLength: 1 + more(names.length).length + ending.length,
    appendTo: (summary) => withNames(summary, names, and, more, ending),
  };
}

const enWhites = { picker: "white", warm: "warm white", cool: "cool white" };

const enState = (state: LightsState) => {
  if (state.is === "at") return `at ${state.percent}%`;
  if (state.is !== "look") return state.is;
  const { look } = state;
  if ("colour" in look) return look.colour.toLowerCase();
  return look.bright ? `bright ${enWhites[look.white]}` : enWhites[look.white];
};

const enSubject = (subject: Subject) =>
  subject.kind === "home"
    ? "All lights"
    : subject.kind === "place"
      ? `${subject.name} lights`
      : subject.name;

const enNotAllowed = "I'm not allowed to do that.";
const enCannotPutBack = "There's nothing I can put back.";
const enTryInAMinute = "Try again in a minute.";

// Settings' pages keep their English names.
function enSwitchOn(refusal: SwitchRefusal, appName?: string): string {
  const where = switchesFor(refusal);
  if (where === null) return "Something it needs isn't available.";
  if (where === "agents") return `It can be switched on in ${agentsPage}.`;
  const appSettings = appName
    ? `${appName}${appName.endsWith("s") ? "'" : "'s"} settings`
    : "the app's settings";
  return where === "both"
    ? `It can be switched on in ${agentsPage} and in ${appSettings}.`
    : `It can be switched on in ${appSettings}.`;
}

function enRefused(refusal: AiToolRefusal): string {
  switch (refusal.code) {
    case "not_allowed":
      return enNotAllowed;
    case "areas_off":
    case "offer_off":
    case "offer_needs":
      return `${enNotAllowed} ${enSwitchOn(refusal)}`;
    case "apps_off":
      return "I'm not allowed to use what apps bring. Each app's settings decide it.";
    case "device_not_for_agents":
      return "Only a person can change that device.";
    case "needs_person":
      return "A person needs to do that.";
    case "needs_screen":
      return "Only someone at a screen can do that.";
    case "not_found":
      return refusal.thing === "device"
        ? "That device isn't there."
        : refusal.thing === "speaker"
          ? "That speaker isn't there."
          : "That isn't there anymore.";
    case "history_too_far":
      return `I can only look back ${plural("en", refusal.days, { one: "# day", other: "# days" })}.`;
    case "conflict":
      return "That clashes with how things are now.";
    case "limited":
      switch (refusal.what) {
        case "device_commands":
          return `Too many device commands just now. ${enTryInAMinute}`;
        case "tool_calls":
          return `Too many requests just now. ${enTryInAMinute}`;
        case "announcements":
          return refusal.seconds === undefined
            ? `Too many announcements just now. ${enTryInAMinute}`
            : `Too many announcements just now. Try again in ${plural("en", refusal.seconds, { one: "# second", other: "# seconds" })}.`;
      }
      break;
    case "turn_ended":
      return "The request ended before that was done.";
    case "unavailable":
      return "The app isn't running just now. Try again in a while.";
    case "timeout":
      return "The app didn't answer in time.";
    case "mood_not_restorable":
      return "I can't undo a mood.";
    case "change_gone":
      return refusal.asked
        ? "That change can't be put back anymore."
        : enCannotPutBack;
    case "speaker_offline":
      return "That speaker is offline.";
    case "speaker_muted":
      return "That speaker is muted.";
    case "speaker_turned_down":
      return "That speaker is turned all the way down.";
    case "speaker_busy":
      return `That speaker already has announcements waiting. ${enTryInAMinute}`;
    case "speech_unavailable":
      return "Speech isn't running just now.";
    case "invalid_input":
    case "unknown_tool":
    case "too_large":
    case "failed":
      break;
  }
  return "That didn't work.";
}

const en: Replies = {
  changed: (subject, state) => `${enSubject(subject)} ${enState(state)}.`,
  already: (subject, state) =>
    `${enSubject(subject)} already ${enState(state)}.`,
  roomRules: (state, already) =>
    `Lights ${already ? "already " : ""}${enState(state)} where room rules allow.`,
  allOff: (subject) =>
    `${enSubject(subject)} ${subject.kind === "light" ? "is" : "are"} off.`,
  noLights: (subject) =>
    subject.kind === "home"
      ? "There are no lights."
      : `No lights in ${subject.name}.`,
  notAnswering: (subject) => `${enSubject(subject)} didn't answer.`,
  noColour: (subject) =>
    subject.kind === "home"
      ? "No light can show colours."
      : subject.kind === "place"
        ? `No light in ${subject.name} can show colours.`
        : `${subject.name} can't show colours.`,
  cannotShowColour: (names) =>
    colourWarning(
      names,
      "and",
      (count) => `${count} more`,
      " can't show colours.",
    ),
  missedLights: (summary, names, allOffline, reserved) =>
    withNames(
      summary,
      names,
      "and",
      (count) => `${count} more`,
      allOffline ? " didn't answer." : " couldn't be changed.",
      reserved,
    ),
  nothingChanged: "Nothing changed.",
  putBack: "Put back.",
  somePutBack: "Some lights were put back.",
  nothingPutBack: "Nothing was put back.",
  restoreIssues: {
    changed: "Someone else has changed a light since.",
    offline: "A light is offline.",
    uncertain: "A light still has a command pending.",
    limited: "The device command limit blocked a restore.",
    failed: "A light couldn't be restored.",
  },
  changedSince: (by, lights) =>
    `I can't undo that: ${by ?? "someone else"} has changed ${lights === 1 ? "that light" : "the lights"} since, and I only undo my own changes.`,
  cannotPutBack: enCannotPutBack,
  moodSet: (mood, room) => `${mood} in ${room}.`,
  noSuchMood: (mood, room) =>
    room
      ? `${room} has no mood called ${mood}.`
      : `There's no mood called ${mood}.`,
  cannotRunMood: (refusal, appName) =>
    `I'm not allowed to run that mood. ${enSwitchOn(refusal, appName)}`,
  duplicateMood: (mood, room) =>
    room
      ? `More than one mood in ${room} is called ${mood}.`
      : `More than one mood in the same room is called ${mood}.`,
  whichMoodRoom: (mood) =>
    `Which room? Several have a mood called ${mood}. Say the room too.`,
  noTimers: "I can't set timers yet.",
  heardButCantHelp: (heard) =>
    `I heard “${heard}”, but I can't help with that yet.`,
  cantHelpYet: "I can't help with that yet.",
  notInARoom: "I'm not in a room yet. Choose my room in Settings, Devices.",
  whichRoom: "Which room's lights? Say the room too.",
  whichNamed: (kind, name) => `Which ${kind}? More than one is named ${name}.`,
  notAllowed: enNotAllowed,
  refused: enRefused,
};

const deWhites = { picker: "weiß", warm: "warmweiß", cool: "kaltweiß" };

const deState = (state: LightsState) => {
  if (state.is === "at") return `auf ${state.percent} %`;
  if (state.is !== "look") {
    return { on: "an", off: "aus", brighter: "heller", dimmer: "dunkler" }[
      state.is
    ];
  }
  const { look } = state;
  if ("colour" in look) return deColourNames[look.colour];
  return look.bright ? "hell" : deWhites[look.white];
};

// "Küche: Licht an", since a room's article in German goes by its name.
const deSaid = (subject: Subject, words: string) =>
  subject.kind === "home"
    ? `Alle Lichter ${words}.`
    : subject.kind === "place"
      ? `${subject.name}: Licht ${words}.`
      : `${subject.name} ${words}.`;

const deNotAllowed = "Das darf ich nicht.";
const deCannotPutBack = "Da kann ich nichts zurückstellen.";
const deTryInAMinute = "Versuch es in einer Minute noch einmal.";

// Settings' pages keep their English names in German too.
function deSwitchOn(refusal: SwitchRefusal, appName?: string): string {
  const where = switchesFor(refusal);
  if (where === null) return "Etwas, das dafür nötig ist, fehlt.";
  if (where === "agents")
    return `Das lässt sich unter ${agentsPage} einschalten.`;
  const appSettings = appName
    ? `den Einstellungen von ${appName}`
    : "den Einstellungen der App";
  return where === "both"
    ? `Das lässt sich unter ${agentsPage} und in ${appSettings} einschalten.`
    : `Das lässt sich in ${appSettings} einschalten.`;
}

function deRefused(refusal: AiToolRefusal): string {
  switch (refusal.code) {
    case "not_allowed":
      return deNotAllowed;
    case "areas_off":
    case "offer_off":
    case "offer_needs":
      return `${deNotAllowed} ${deSwitchOn(refusal)}`;
    case "apps_off":
      return "Ich darf nichts nutzen, was Apps mitbringen. Das entscheiden die Einstellungen jeder App.";
    case "device_not_for_agents":
      return "Dieses Gerät kann nur ein Mensch ändern.";
    case "needs_person":
      return "Das muss ein Mensch machen.";
    case "needs_screen":
      return "Das geht nur an einem Bildschirm.";
    case "not_found":
      return refusal.thing === "device"
        ? "Dieses Gerät gibt es nicht."
        : refusal.thing === "speaker"
          ? "Diesen Lautsprecher gibt es nicht."
          : "Das gibt es nicht mehr.";
    case "history_too_far":
      return `Ich kann nur ${plural("de", refusal.days, { one: "# Tag", other: "# Tage" })} zurückschauen.`;
    case "conflict":
      return "Das passt nicht dazu, wie es gerade ist.";
    case "limited":
      switch (refusal.what) {
        case "device_commands":
          return `Zu viele Gerätebefehle. ${deTryInAMinute}`;
        case "tool_calls":
          return `Zu viele Anfragen. ${deTryInAMinute}`;
        case "announcements":
          return refusal.seconds === undefined
            ? `Zu viele Durchsagen. ${deTryInAMinute}`
            : `Zu viele Durchsagen. Versuch es in ${plural("de", refusal.seconds, { one: "# Sekunde", other: "# Sekunden" })} noch einmal.`;
      }
      break;
    case "turn_ended":
      return "Die Anfrage war vorbei, bevor das erledigt war.";
    case "unavailable":
      return "Die App läuft gerade nicht. Versuch es später noch einmal.";
    case "timeout":
      return "Die App hat nicht rechtzeitig geantwortet.";
    case "mood_not_restorable":
      return "Eine Stimmung kann ich nicht rückgängig machen.";
    case "change_gone":
      return refusal.asked
        ? "Diese Änderung kann ich nicht mehr zurückstellen."
        : deCannotPutBack;
    case "speaker_offline":
      return "Dieser Lautsprecher ist offline.";
    case "speaker_muted":
      return "Dieser Lautsprecher ist stummgeschaltet.";
    case "speaker_turned_down":
      return "Dieser Lautsprecher ist ganz heruntergedreht.";
    case "speaker_busy":
      return `Bei diesem Lautsprecher warten schon Durchsagen. ${deTryInAMinute}`;
    case "speech_unavailable":
      return "Die Sprachausgabe läuft gerade nicht.";
    case "invalid_input":
    case "unknown_tool":
    case "too_large":
    case "failed":
      break;
  }
  return "Das hat nicht geklappt.";
}

const de: Replies = {
  changed: (subject, state) => deSaid(subject, deState(state)),
  already: (subject, state) => deSaid(subject, `schon ${deState(state)}`),
  roomRules: (state, already) =>
    `Licht ${already ? "schon " : ""}${deState(state)}, wo es die Raumregeln erlauben.`,
  allOff: (subject) =>
    deSaid(subject, subject.kind === "home" ? "sind aus" : "ist aus"),
  noLights: (subject) =>
    subject.kind === "home"
      ? "Es gibt kein Licht."
      : `${subject.name}: kein Licht.`,
  notAnswering: (subject) =>
    deSaid(
      subject,
      subject.kind === "home" ? "antworten nicht" : "antwortet nicht",
    ),
  noColour: (subject) =>
    subject.kind === "home"
      ? "Kein Licht kann Farben zeigen."
      : subject.kind === "place"
        ? `${subject.name}: Kein Licht kann Farben zeigen.`
        : `${subject.name} kann keine Farben zeigen.`,
  cannotShowColour: (names) =>
    colourWarning(
      names,
      "und",
      (count) => `${count} weitere`,
      names.length > 1
        ? " können keine Farben zeigen."
        : " kann keine Farben zeigen.",
    ),
  missedLights: (summary, names, allOffline, reserved) =>
    withNames(
      summary,
      names,
      "und",
      (count) => `${count} weitere`,
      allOffline
        ? names.length > 1
          ? " antworten nicht."
          : " antwortet nicht."
        : names.length > 1
          ? " konnten nicht geändert werden."
          : " konnte nicht geändert werden.",
      reserved,
    ),
  nothingChanged: "Nichts geändert.",
  putBack: "Zurückgestellt.",
  somePutBack: "Einige Lichter wurden zurückgestellt.",
  nothingPutBack: "Nichts wurde zurückgestellt.",
  restoreIssues: {
    changed: "Jemand anderes hat inzwischen ein Licht geändert.",
    offline: "Ein Licht ist offline.",
    uncertain: "Bei einem Licht steht noch ein Befehl aus.",
    limited:
      "Das Limit für Gerätebefehle hat eine Wiederherstellung verhindert.",
    failed: "Ein Licht konnte nicht zurückgestellt werden.",
  },
  changedSince: (by, lights) =>
    `Das kann ich nicht rückgängig machen: ${by ?? "Jemand anderes"} hat ${lights === 1 ? "diese Lampe" : "das Licht"} inzwischen geändert, und ich mache nur meine eigenen Änderungen rückgängig.`,
  cannotPutBack: deCannotPutBack,
  moodSet: (mood, room) => `${room}: ${mood}.`,
  noSuchMood: (mood, room) =>
    room
      ? `${room}: keine Stimmung „${mood}“.`
      : `Es gibt keine Stimmung „${mood}“.`,
  cannotRunMood: (refusal, appName) =>
    `Ich darf diese Stimmung nicht starten. ${deSwitchOn(refusal, appName)}`,
  duplicateMood: (mood, room) =>
    room
      ? `${room}: Mehrere Stimmungen heißen „${mood}“.`
      : `Mehrere Stimmungen im selben Raum heißen „${mood}“.`,
  whichMoodRoom: (mood) =>
    `Welcher Raum? Mehrere haben die Stimmung „${mood}“. Sag den Raum mit dazu.`,
  noTimers: "Ich kann noch keine Timer stellen.",
  heardButCantHelp: (heard) =>
    `Ich habe „${heard}“ gehört, aber dabei kann ich noch nicht helfen.`,
  cantHelpYet: "Dabei kann ich noch nicht helfen.",
  notInARoom:
    "Ich bin noch in keinem Raum. Wähle meinen Raum unter Settings, Devices.",
  whichRoom: "Welcher Raum? Sag den Raum mit dazu.",
  whichNamed: (kind, name) =>
    `Mehrere ${{ room: "Räume", floor: "Etagen", light: "Lampen" }[kind]} heißen „${name}“. Welche davon meinst du?`,
  notAllowed: deNotAllowed,
  refused: deRefused,
};

export const replies: Record<SpeechLanguage, Replies> = { en, de };
