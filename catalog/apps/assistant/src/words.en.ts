// What the Assistant shows in English: its manifest and its pages. What it
// says aloud and what it hears are in replies.ts and sentences.ts, and the
// commands its page suggests are in the language speech uses (ui/words.ts).

export type SpokenLine = readonly (string | { readonly speech: string })[];

export const en = {
  name: "Assistant",
  summary: "Controls lights by voice or typed request.",
  controlReason: "To control your lights when you ask.",
  modelsReason:
    "To answer more than simple commands, from what you ask and your home's names.",
  speakersReason: "To list your smart speakers on its page.",
  placesReason: "To show which room each smart speaker is in.",
  modelAction: "The AI model it asks",
  threadsAction: "The conversations",
  threadAction: "A conversation",
  archiveThreadAction: "Archive a conversation",
  deleteThreadAction: "Delete a conversation",
  deleteThreadsAction: "Delete all conversations",

  /** Each language's name, as a sentence on the page names it. */
  languageNames: { en: "English", de: "German" },
  /** The marks around something to say. */
  quote: { open: "“", close: "”" },

  setup: "Setup",
  setUp: "Set up",
  tryFirst: "Try your first command",
  tryIt: "Try it",
  done: "Done",
  smartSpeakers: "Smart speakers",
  yourSpeakers: "Your smart speakers",
  addSpeaker: "Add a smart speaker",
  noSpeaker: "No smart speaker yet",
  language: "Language",
  whatToSay: "What you can say",

  ready: (language: string) => `Ready in ${language}`,
  /** Beside Ready, when the home's moods didn't fit what speech can learn. */
  moodsLeftOut: "Moods can't be used by voice: too many names.",
  assignSpeakerRoom: "Assign a room to a smart speaker to try a command.",
  /** Before the first command to try, in quotes. */
  try: "Try",
  /** After it, for a command that doesn't name the room. */
  atSpeakerIn: (room: string) => ` at a speaker in ${room}`,
  /** Under the first command on Setup. */
  wakeWordIn: (room: string) =>
    `At a speaker in ${room}, say its wake word first.`,
  wakeWord: "Say your speaker's wake word first.",

  /** What the first card says when every online smart speaker is muted. */
  muted: {
    title: "Microphones off",
    help: "All online smart speakers are muted. Turn their microphones on from a speaker's page.",
  },
  hearing: {
    noSentences: {
      title: "It doesn't speak this language",
      help: "Choose another language below.",
    },
    noNames: {
      title: "Add a room or a light first",
      help: "It learns the names of your rooms and lights, and starts listening once there's one.",
    },
    tooManyNames: {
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
    noSpeaker: {
      title: "No smart speaker yet",
      help: "You talk to the Assistant through a smart speaker. Add one, and it shows up here.",
    },
    ready: {
      title: "Control your home with your voice",
      help: "Say your speaker's wake word, then what you'd like.",
    },
    downloading: (language: string) =>
      `Downloading speech recognition for ${language}`,
    learning: "Learning your rooms and lights",
    switching: (language: string) => `Switching to ${language}`,
    keepsWorking: (language: string) => `${language} keeps working until then.`,
    gettingReady: "Getting ready to listen",
    stillSpeak: (language: string) => `You can still speak ${language}.`,
    takesMinutes:
      "This takes a few minutes. Until then, your smart speakers won't respond.",
  },

  /** What each thing to say does, beside it. */
  examples: {
    speakersRoom: "The lights in the speaker's room",
    anyRoom: "Any room or floor, by its name",
    brighter: (brighter: string, dimmer: string): SpokenLine => [
      "Or ",
      { speech: brighter },
      " and ",
      { speech: dimmer },
    ],
    colour: (bright: string, blue: string): SpokenLine => [
      "Or ",
      { speech: bright },
      ", or a colour such as ",
      { speech: blue },
    ],
    mood: "A room's mood, by its name",
  },

  /** A smart speaker's line under its name: its room, and what stops it. */
  speaker: {
    noRoom: "No room",
    offline: (where: string) => `${where} · Not responding · check its power`,
    muted: (where: string) =>
      `${where} · Microphones off · turn them on from its page`,
    unplaced: "No room · say the room when you ask",
  },

  model: {
    title: "AI model",
    help: (undo: string): SpokenLine => [
      "It answers what simple commands don't cover, with your home's names and what was said earlier in the conversation. It can get things wrong: say “",
      { speech: undo },
      "” and it sets back what it changed.",
    ],
    downHelp: (since: string) =>
      `It hasn't answered since ${since}. Simple commands still work.`,
    none: "Simple commands only",
    noneHelp: "With an AI model, it can answer anything else too.",
    choose: "Choose a model",
    example:
      "Anything else goes to the AI model, and takes a few seconds longer",
    exampleDown: "Anything else needs the AI model, which isn't answering",
    exampleWithout: "Anything else needs an AI model",
    /** What follows the second thing to try, with what the speaker says. */
    secondTry: (oneMoment: string): SpokenLine => [
      "Then something the simple commands don't cover. The AI model works it out, so the answer takes a few seconds longer; after five, the speaker says “",
      { speech: oneMoment },
      "”.",
    ],
    firstTryHelp:
      "A simple command like this one is answered in your home, in about a second.",
    /**
     * The model's row: Local, a model in the home, or Cloud, one online,
     * as AI Models in Settings says it, then where it runs.
     */
    localOrCloud: { local: "Local", cloud: "Cloud" },
    markLine: (mark: string, name: string) => `${mark} · ${name}`,
  },

  /** How long conversations are kept: its settings, and its page's section. */
  keeping: {
    archiveAfter: "Archive conversations",
    archiveAbout:
      "Moves a conversation to Archived this long after it was last used. Conversations on smart speakers go there at once.",
    deleteAfter: "Delete archived conversations",
    deleteAbout: "Deletes a conversation this long after it moved to Archived.",
    after: (days: number) => `After ${days} days`,
    never: "Never",
    title: "Conversations",
    /** How long they're kept, in days, or null for always. */
    kept: (archive: number | null, remove: number | null) =>
      archive === null
        ? remove === null
          ? "Conversations stay until you delete them."
          : `Conversations stay until you delete them. Archived ones are deleted after ${remove} days.`
        : remove === null
          ? `Conversations move to Archived after ${archive} days without use, and stay there.`
          : `Conversations move to Archived after ${archive} days without use, and are deleted ${remove} days later.`,
    deleteAll: "Delete all conversations",
    deleteAllAsk:
      "Delete every conversation, archived ones too? This can't be undone.",
    delete: "Delete",
    keep: "Keep",
    deleteFailed: "The conversations weren't deleted. Try again.",
  },

  loadFailed: {
    title: "The Assistant's settings didn't load",
    help: "The Assistant didn't answer. Try again in a moment.",
    retry: "Try again",
  },

  /** The language smart speakers hear and speak, which Household sets. */
  speech: {
    fallback: (language: string) =>
      `${language} isn’t available for speech, so smart speakers speak English.`,
    follows:
      "It listens and replies in the home’s language. Switching takes a few minutes.",
    change: "Change in Household",
  },
};
