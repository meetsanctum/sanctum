import type {
  DeviceInfo,
  Hearing,
  HearingFailure,
  SpeechLanguage,
} from "@meetsanctum/app-sdk";
import { languages } from "@meetsanctum/ui-sdk";

// What the Assistant's page says: what to say in each language, and how
// speech recognition is getting on, as plain steps.

const germanRoomCommand = "Mach das Licht aus";

/** A few things to say, in the language the Assistant listens in. */
export function examples(language: SpeechLanguage, room: string | null) {
  // A German room takes an article its name decides, so its examples name
  // one that's sure.
  const place = room ?? "Kitchen";
  return language === "de"
    ? [
        { say: germanRoomCommand, what: "The lights in the speaker's room" },
        {
          say: "Schalte das Licht im Wohnzimmer ein",
          what: "Any room or floor, by its name",
        },
        {
          say: "Stell das Licht auf vierzig Prozent",
          what: "Or heller and dunkler",
        },
        {
          say: "Mach das Licht warmweiß",
          what: "Or hell, or a colour such as blau",
        },
        {
          say: "Stell das Wohnzimmer auf Abend",
          what: "A room's mood, by its name",
        },
        {
          say: "Mach das rückgängig",
          what: "Undoes the last light change if no mood has run since",
        },
      ]
    : [
        {
          say: "Turn off the lights",
          what: "The lights in the speaker's room",
        },
        {
          say: `Turn on the ${place} lights`,
          what: "Any room or floor, by its name",
        },
        {
          say: "Set the lights to forty percent",
          what: "Or brighter and dimmer",
        },
        {
          say: "Make the lights warm white",
          what: "Or bright, or a colour such as blue",
        },
        {
          say: `Set the ${place} to Evening`,
          what: "A room's mood, by its name",
        },
        {
          say: "Put it back",
          what: "Undoes the last light change if no mood has run since",
        },
      ];
}

/** The first thing to try, in a room the household has. */
export function firstTry(language: SpeechLanguage, room: string) {
  return language === "de" ? germanRoomCommand : `Turn off the ${room} lights`;
}

export const assignSpeakerRoom =
  "Assign a room to a smart speaker to try a command.";

/** Beside Ready, when the home's moods didn't fit what speech can learn. */
export const moodsLeftOut = "Moods can't be used by voice: too many names.";

/** What the first card says when every online smart speaker is muted. */
export const mutedWords = {
  title: "Microphones off",
  help: "All online smart speakers are muted. Turn their microphones on from a speaker's page.",
};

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
const failures: Record<
  Exclude<HearingFailure, "assistant_off">,
  Omit<HearingWords, "step">
> = {
  no_sentences: {
    title: "It doesn't speak this language",
    help: "Choose another language below.",
  },
  no_names: {
    title: "Add a room or a light first",
    help: "It learns the names of your rooms and lights, and starts listening once there's one.",
  },
  too_many_names: {
    title: "Too many names to learn",
    help: "Your home has more rooms and lights than speech recognition can learn.",
  },
  memory: {
    title: "Not enough memory for speech recognition",
    help: "Speech recognition needs more free memory. It tries again by itself.",
  },
  unavailable: {
    title: "Speech recognition isn't working",
    help: "Speech recognition tries again by itself.",
  },
};

/** What the first card says about hearing, or null for the shell to say. */
export function hearingWords(hearing: Hearing): HearingWords | null {
  const { activeLanguage } = hearing;
  const name = languages[hearing.speechLanguage].name;
  if (hearing.state === "failed") {
    return hearing.failure === "assistant_off"
      ? null
      : failures[hearing.failure];
  }
  if (hearing.state === "no_speaker") {
    return {
      title: "No smart speaker yet",
      help: "You talk to the Assistant through a smart speaker. Add one, and it shows up here.",
      action: "addDevices",
    };
  }
  if (hearing.state === "ready") {
    return {
      title: "Control your home with your voice",
      help: "Say your speaker's wake word, then what you'd like.",
    };
  }
  const step =
    hearing.state === "downloading"
      ? `Downloading speech recognition for ${name}`
      : "Learning your rooms and lights";
  return activeLanguage && activeLanguage !== hearing.speechLanguage
    ? {
        title: `Switching to ${name}`,
        help: `${languages[activeLanguage].name} keeps working until then.`,
        step,
      }
    : {
        title: "Getting ready to listen",
        help: activeLanguage
          ? `You can still speak ${languages[activeLanguage].name}.`
          : "This takes a few minutes. Until then, your smart speakers won't respond.",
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
export function speakerLine(device: DeviceInfo, room: string | null): string {
  const where = room ?? "No room";
  if (device.availability === "offline") {
    return `${where} · Not responding · check its power`;
  }
  if (listeningAudio(device)?.state?.muted) {
    return `${where} · Microphones off · turn them on from its page`;
  }
  return room ? room : "No room · say the room when you ask";
}

/** Something only the AI model answers, to say in the speaker's room. */
export function modelTry(language: SpeechLanguage, room: string | null) {
  if (language === "de") return "Mach es hier gemütlich";
  return room ? `Make it cosy in the ${room}` : "Make it cosy in here";
}

/** The AI model's row: where requests go and when it stopped answering. */
export function modelLine(
  source: { name: string; inHome: boolean },
  downSince: string | null,
) {
  const where = source.inHome
    ? "receives requests on your home network"
    : "what you ask it leaves your home";
  return downSince
    ? `${source.name} · ${where} · not answering since ${downSince}`
    : `${source.name} · ${where}`;
}

export const modelWords = {
  title: "AI model",
  help: "The Assistant handles commands it can carry out directly in your home. Requests it can’t resolve may go to the AI model with room and device names and recent exchanges from the same device. If the model gets something wrong, “Put it back” can undo the last light change if no mood has run since.",
  downHelp: "Commands the Assistant handles directly still work.",
  none: "Simple commands only",
  noneHelp: "With an AI model, it can answer anything else too.",
  choose: "Choose a model",
  example: "Anything else goes to the AI model, and takes a few seconds longer",
  exampleDown: "The AI model hasn't answered its latest check",
  exampleWithout: "Anything else needs an AI model",
  secondTry:
    "Then something the simple commands don't cover. The AI model takes a few seconds longer. If you're still waiting, the speaker lets you know it's working on your request.",
  firstTryHelp:
    "A simple command like this one is answered in your home, in about a second.",
};
