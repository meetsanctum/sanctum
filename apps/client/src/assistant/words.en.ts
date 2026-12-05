import { productName } from "../brand";

// What the chat with the Assistant says in English: the way in at the
// sidebar's foot, the composer and the model under it, the examples of a new
// conversation, Conversations, what a request under way and one that ended
// without a reply show, and the chat without an AI model. The replies' own
// words come from the Assistant.

export const en = {
  /** The icon at the sidebar's foot and View's item in the desktop app. */
  ask: "Ask the Assistant",
  /** The composer's field, for a screen reader and as its placeholder. */
  field: "Ask the Assistant",
  send: "Send",
  stop: "Stop",
  /** The conversation, for a screen reader. */
  conversation: "Conversation",
  /** A request under way, before the Assistant asked its AI model. */
  working: "Working on it",
  /** A request under way while its AI model works on it: "Asking Qwen3 8B". */
  asking: (model: string) => `Asking ${model}`,
  /** A request that ended without a reply, by why it ended. */
  ended: {
    done: "No reply",
    taken_over: "Stopped",
    stopped: "Stopped",
    timed_out: "Stopped, as it took too long",
    unavailable: "The Assistant isn't running right now.",
    limited: "Too many requests just now.",
    failed: "The Assistant couldn't answer that.",
  },
  /** A request the core didn't take, such as one sent while it was away. */
  notSent: "That wasn't sent. Check the connection, then try again.",
  noModel: {
    title: "To ask the Assistant anything, add an AI model.",
    detail: `Fast commands work without one, like “Turn off the Office lights”. A model can run locally, on ${productName} or a computer in your home, or in the cloud with an AI provider.`,
    add: "Add an AI model",
  },
  /** The model under the field: this conversation's, as a menu. */
  model: {
    /** The menu's button, for a screen reader: "… Qwen3 8B". */
    button: (model: string) => `AI model for this conversation: ${model}`,
    menu: "AI model for this conversation",
    /** Beside the home's model, which every new conversation starts with. */
    home: "Home's model",
    /** Where an Ollama model online is reached: "Ollama on Office Mac". */
    ollamaOn: (where: string) => `Ollama on ${where}`,
    settings: "AI Models in Settings…",
    /** Where the conversation went from a Local model to a Cloud one. */
    staysLocal: "Earlier messages stay local",
  },
  /** A new conversation's examples, from the home's own rooms and devices. */
  examples: {
    label: "Examples",
    lightsOff: (room: string) => `Turn off the ${room} lights`,
    cosy: (room: string) => `Make it cosy in the ${room}`,
    shut: (device: string) => `Is the ${device} shut?`,
  },
  /** The household's conversations, a sidebar inside the chat. */
  conversations: {
    title: "Conversations",
    show: "Show conversations",
    hide: "Hide conversations",
    new: "New",
    newLabel: "New conversation",
    today: "Today",
    yesterday: "Yesterday",
    earlier: "Earlier",
    archived: "Archived",
    /** Back from Archived to the rest. */
    back: "Conversations",
    settings: "Settings",
    none: "No conversations yet",
    noneArchived: "Nothing in Archived",
    /** Its ⋯ menu, for a screen reader: "More for Turn off the lights". */
    more: (title: string) => `More for ${title}`,
    archive: "Archive",
    unarchive: "Unarchive",
    delete: "Delete…",
    deleteAsk: {
      title: "Delete this conversation?",
      description: (title: string) =>
        `“${title}” and everything said in it are deleted for everyone in the home. This can't be undone.`,
      confirm: "Delete",
      failed: "The conversation wasn't deleted. Try again.",
    },
    cancel: "Cancel",
    /** A list or a conversation the core didn't give. */
    listFailed: "Conversations couldn't be loaded.",
    openFailed: "That conversation couldn't be opened. Try again.",
    changeFailed: "That didn't work. Try again.",
  },
};
