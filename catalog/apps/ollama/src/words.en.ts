// What Ollama shows in English: its manifest and its page. Sizes are
// written in each language's numbers by the page (ui/words.ts).

export const en = {
  name: "Ollama",
  summary: "AI models on Sanctum itself, so what's asked stays in your home.",
  reason: "To answer what's asked without it leaving your home.",
  actions: {
    status: "Models on Sanctum",
    download: "Download a model",
    stop: "Stop a download",
    remove: "Remove a model",
  },

  didntLoad: "Ollama’s page didn’t load",
  triesAgain: "It tries again shortly.",

  thisSanctum: "This Sanctum",
  processor: (processor: string) => `Processor: ${processor}`,
  processorSlow: (processor: string) =>
    `Processor: ${processor}. Likely too slow: an open question can take several minutes.`,
  namedCores: (name: string, cores: number) => `${name}, ${cores} cores`,
  cores: (cores: number) => `${cores} cores`,
  memory: (total: string, room: string) =>
    `Memory: ${total}, with ${room} free for models`,
  storage: (free: string) => `Storage: ${free} free`,
  slowHelp:
    "For quicker answers, use Ollama on a computer in your home, or an AI provider, from Settings → AI Models.",

  models: "Models on Sanctum",
  notAnswering: "Ollama isn’t answering. Its models show here once it answers.",
  none: "None yet.",
  /** A model's size and the memory it takes. */
  usesAbout: (memory: string) => `uses about ${memory} of memory`,
  remove: "Remove",
  removeAsk: (name: string) =>
    `Remove ${name}? Downloading it again takes a while.`,
  keep: "Keep it",

  retry: "Try again",
  cancel: "Cancel",
  stopDownload: "Stop download",
  downloadingNamed: (name: string) => `Downloading ${name}`,
  /** How a download is getting on, a part at a time. */
  progress: {
    failed: (problem: string) => `Couldn't download: ${problem}`,
    interrupted: "The download broke off",
    starting: "Starting the download",
    downloading: "Downloading",
    lessThanAMinute: "less than a minute left",
    aMinute: "about a minute left",
    minutes: (minutes: number) => `about ${minutes} minutes left`,
  },

  /** What didn't happen, and what to do. */
  refused: {
    remove: {
      title: (name: string) => `Couldn’t confirm that ${name} was removed`,
      reason: "Check the model list before trying again.",
    },
    cancel: {
      title: (name: string) => `Couldn’t cancel the download of ${name}`,
      reason: "Press Cancel again in a moment.",
    },
    stop: {
      title: (name: string) => `${name} didn’t stop downloading`,
      reason: "Press Stop download again in a moment.",
    },
    download: {
      title: (name: string) => `${name} didn’t download`,
      reason: "Ollama didn’t start it. Try again in a moment.",
    },
  },

  offered: "Download a model",
  download: "Download",
  anyway: "Download anyway",
  anywaySlow: "Answers on this Sanctum will be slow.",
  unchecked: "Couldn’t check the memory and storage available for downloads.",
  allHere: "Every model offered here is on this Sanctum.",
  about:
    "Models that handle your home’s tools well. The circle shows how much of the memory free for models each takes; one that doesn’t fit stays listed, with Download off. What’s asked of them stays in your home.",
  /** What's free for models, beside the section's heading. */
  free: (memory: string) => `${memory} of memory free for models`,
  freeWithStorage: (memory: string, storage: string) =>
    `${memory} of memory and ${storage} of storage free for models`,

  /** What a model takes of the memory and storage free for models. */
  capacity: {
    of: (needed: string, room: string) => `${needed} of ${room}`,
    tight: "Tight",
    tooLarge: "Too large",
    fitsMemory: (of: string) => `Uses ${of} memory`,
    usesMemory: (of: string) => `uses ${of} memory`,
    needsMemory: (of: string) => `needs ${of} memory`,
    download: (size: string) => `${size} download`,
    needsStorage: (of: string) => `needs ${of} storage`,
  },
  /** The ring's label. */
  ring: {
    unknown: (name: string) => `${name}: the memory free isn't known`,
    over: (name: string) => `${name} needs more memory than is free for models`,
    takes: (name: string, share: string) =>
      `${name} takes ${share} of the memory free for models`,
  },
};
