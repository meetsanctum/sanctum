import { productName } from "../brand";

// What the chat with the Assistant says in English: the way in at the
// sidebar's foot, the composer, what a request under way and one that ended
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
};
