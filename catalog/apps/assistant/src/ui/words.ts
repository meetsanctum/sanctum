import type {
  DeviceInfo,
  Hearing,
  HearingFailure,
  SpeechLanguage,
} from "@meetsanctum/app-sdk";

import type { AssistantWords } from "../words";

// What the Assistant's page says, from its words in the screen's language
// (../words.en.ts), and what to say to a smart speaker, in the language
// speech uses: they differ where someone's screens use their own language.

const germanLightsOff = "Mach das Licht aus";

/** What to say, and the words a page's line quotes, in each speech language. */
const spoken = {
  en: {
    off: "Turn off the lights",
    firstTry: (room: string) => `Turn off the ${room} lights`,
    leavesRoomOut: false,
    modelTry: (room: string | null) =>
      room ? `Make it cosy in the ${room}` : "Make it cosy in here",
    room: (room: string) => `Turn on the ${room} lights`,
    level: "Set the lights to forty percent",
    white: "Make the lights warm white",
    mood: (room: string) => `Set the ${room} to Evening`,
    undo: "Put it back",
    brighter: "brighter",
    dimmer: "dimmer",
    bright: "bright",
    blue: "blue",
    oneMoment: "One moment",
    /** A room for the examples while no speaker has one. */
    someRoom: "Kitchen",
  },
  de: {
    off: germanLightsOff,
    // A German command leaves the room to the speaker it's said at.
    firstTry: () => germanLightsOff,
    leavesRoomOut: true,
    modelTry: () => "Mach es hier gemütlich",
    // A German room takes an article its name decides, so the examples
    // name one that's sure.
    room: () => "Schalte das Licht im Wohnzimmer ein",
    level: "Stell das Licht auf vierzig Prozent",
    white: "Mach das Licht warmweiß",
    mood: () => "Stell das Wohnzimmer auf Abend",
    undo: "Mach das rückgängig",
    brighter: "heller",
    dimmer: "dunkler",
    bright: "hell",
    blue: "blau",
    oneMoment: "Einen Moment",
    someRoom: "Wohnzimmer",
  },
} satisfies Record<SpeechLanguage, object>;

/** A few things to say, in the language the Assistant listens in. */
export function examples(
  words: AssistantWords,
  language: SpeechLanguage,
  room: string | null,
) {
  const say = spoken[language];
  const place = room ?? say.someRoom;
  const what = words.examples;
  return [
    { say: say.off, what: what.speakersRoom },
    { say: say.room(place), what: what.anyRoom },
    { say: say.level, what: what.brighter(say.brighter, say.dimmer) },
    { say: say.white, what: what.colour(say.bright, say.blue) },
    { say: say.mood(place), what: what.mood },
    { say: say.undo, what: what.undo },
  ];
}

/** The first thing to try, in a room the household has. */
export const firstTry = (language: SpeechLanguage, room: string) =>
  spoken[language].firstTry(room);

/**
 * Whether the first thing to try leaves the room to the speaker it's said
 * at, so the page says which room's speaker to say it at.
 */
export const leavesRoomOut = (language: SpeechLanguage) =>
  spoken[language].leavesRoomOut;

/** Something only the AI model answers, to say in the speaker's room. */
export const modelTry = (language: SpeechLanguage, room: string | null) =>
  spoken[language].modelTry(room);

/** What undoes a light change, said in a speech language. */
export const undoSaid = (language: SpeechLanguage) => spoken[language].undo;

/** What a speaker says when an answer takes a while. */
export const oneMomentSaid = (language: SpeechLanguage) =>
  spoken[language].oneMoment;

export type HearingWords = {
  title: string;
  help: string;
  /** The step it's on, with a bar that moves, while it gets ready. */
  step?: string;
  /** Where the household can put it right. */
  action?: "addDevices";
};

// The shell says when the Assistant is off or paused, and opens its
// settings, so the page adds nothing for that.
const failures = (said: AssistantWords["hearing"]) =>
  ({
    no_sentences: said.noSentences,
    no_names: said.noNames,
    too_many_names: said.tooManyNames,
    memory: said.memory,
    unavailable: said.unavailable,
  }) satisfies Record<
    Exclude<HearingFailure, "assistant_off">,
    Omit<HearingWords, "step">
  >;

/** What the first card says about hearing, or null for the shell to say. */
export function hearingWords(
  words: AssistantWords,
  hearing: Hearing,
): HearingWords | null {
  const { activeLanguage } = hearing;
  const said = words.hearing;
  const name = words.languageNames[hearing.speechLanguage];
  if (hearing.state === "failed") {
    return hearing.failure === "assistant_off"
      ? null
      : failures(said)[hearing.failure];
  }
  if (hearing.state === "no_speaker") {
    return { ...said.noSpeaker, action: "addDevices" };
  }
  if (hearing.state === "ready") return said.ready;
  const step =
    hearing.state === "downloading" ? said.downloading(name) : said.learning;
  return activeLanguage && activeLanguage !== hearing.speechLanguage
    ? {
        title: said.switching(name),
        help: said.keepsWorking(words.languageNames[activeLanguage]),
        step,
      }
    : {
        title: said.gettingReady,
        help: activeLanguage
          ? said.stillSpeak(words.languageNames[activeLanguage])
          : said.takesMinutes,
        step,
      };
}

/** The audio capability whose microphones listen for requests. */
export function listeningAudio(device: DeviceInfo) {
  for (const part of device.capabilities) {
    if (part.kind === "audio" && part.features.listens) return part;
  }
}

/** A smart speaker's line under its name: its room, and what stops it. */
export function speakerLine(
  words: AssistantWords,
  device: DeviceInfo,
  room: string | null,
): string {
  const where = room ?? words.speaker.noRoom;
  if (device.availability === "offline") return words.speaker.offline(where);
  if (listeningAudio(device)?.state?.muted) return words.speaker.muted(where);
  return room ? room : words.speaker.unplaced;
}

/** The AI model's row: where it runs, in Settings' words. */
export function modelLine(
  words: AssistantWords,
  source: { name: string; inHome: boolean },
) {
  return source.inHome
    ? words.model.inHome(source.name)
    : words.model.leavesHome(source.name);
}
