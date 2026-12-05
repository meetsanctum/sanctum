import {
  capabilityOf,
  earlierToolLimit,
  type EarlierExchange,
  type EarlierToolCall,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

// The 5-minute window: each thread's recent requests to the Assistant, so
// "and the dining room too" or "put it back" has something to go on. Kept in
// memory only, for the thread it came from: never written down, never shown
// to another thread, an action's turn, an AI agent or the activity log. Each
// exchange is recorded as it happens, so one cut off by a newer request still
// says what it had done. An exchange's age counts from its reply, or from
// when it was asked if it has no reply.

export const windowLimits = {
  /** How long after a thread's last request its window is kept. */
  ms: 5 * 60_000,
  /**
   * How recent an exchange must be for the next request to follow it: one
   * that goes to an online provider gets earlier exchanges only then, and
   * one that follows the model's answer is heard as open speech.
   */
  withProviderMs: 60_000,
  /** How many earlier exchanges a request gets. */
  exchanges: 6,
  /** How large they may be together, as JSON. */
  bytes: 32 * 1024,
  /** A tool's answer larger than this is kept as a stub. */
  answerBytes: 4 * 1024,
  /** A full Lights answer is kept up to this size. */
  lightsAnswerBytes: 8_000,
};

type KeptAnswer = Pick<
  Extract<EarlierToolCall, { outcome: "answered" }>,
  "text" | "isError"
>;

type KeptTool = {
  name: string;
  input: Record<string, unknown>;
  bytes: number;
  answer?: KeptAnswer | { tooLong: true; isError: boolean };
};

/** One request's exchange, as it happens. */
export type Exchange = {
  asked: string;
  at: Date;
  // When its reply came, or null while there's none.
  repliedAt: Date | null;
  // Whether its reply came from a completed model answer.
  modelAnswer: boolean;
  tools: KeptTool[];
  reply: string | null;
  cutOff: boolean;
  toolBytes: number;
  baseBytes: number;
};

type Window = {
  // The Assistant's run it belongs to: a pause, restart or removal starts
  // the window afresh.
  runId: number;
  speaker?: string;
  exchanges: Exchange[];
  timer: NodeJS.Timeout;
};

const refused: KeptAnswer = { text: "The call was refused.", isError: true };

function toolShown(tool: KeptTool): EarlierToolCall {
  const { name, input, answer } = tool;
  if (!answer) return { name, input, outcome: "unknown" };
  if ("tooLong" in answer) {
    return { name, input, outcome: "too_long", isError: answer.isError };
  }
  return { name, input, outcome: "answered", ...answer };
}

function shown(exchange: Exchange): EarlierExchange {
  return {
    asked: exchange.asked,
    at: exchange.at.toISOString(),
    tools: exchange.tools.map(toolShown),
    reply: exchange.reply,
    cutOff: exchange.cutOff,
  };
}

const sizeOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

const lightsHistory = z.object({
  error: z.string().optional(),
  what: z.string().optional(),
  lights: z.array(z.unknown()),
});
// Each light by its name too, which the Assistant says where ids aren't
// said. One that doesn't read this way is left out, not the whole batch.
const lightBefore = z.object({
  device: z.string(),
  capability: z.string(),
  name: z.string().optional(),
  before: capabilityOf("light").state,
});

/** A large batch can still tell the Assistant what it can put back. */
function lightsBefore(text: string): string | undefined {
  try {
    const parsed = lightsHistory.safeParse(JSON.parse(text));
    if (!parsed.success) return;
    const { lights, ...refusal } = parsed.data;
    const changed = lights.flatMap((light) => {
      const read = lightBefore.safeParse(light);
      return read.success ? [read.data] : [];
    });
    if (changed.length > 0) {
      return JSON.stringify({ ...refusal, lights: changed });
    }
  } catch {
    // An answer without the Lights result has no states to keep.
  }
}

const lastAt = (exchange: Exchange) =>
  (exchange.repliedAt ?? exchange.at).getTime();

export function createRequestWindows(options: { now?: () => Date } = {}) {
  const now = options.now ?? (() => new Date());
  const windows = new Map<string, Window>();

  function drop(thread: string) {
    const window = windows.get(thread);
    if (!window) return;
    clearTimeout(window.timer);
    windows.delete(thread);
  }

  function expiring(thread: string) {
    const timer = setTimeout(() => drop(thread), windowLimits.ms);
    timer.unref();
    return timer;
  }

  return {
    /**
     * Starts a thread's exchange for its new request, and answers what came
     * before it: the last 6, oldest first, within 32 KB. The age limit
     * counts from the reply time, or the request time without a reply.
     */
    begin(
      thread: string,
      runId: number,
      asked: string,
      withinMs: number = windowLimits.ms,
      heardAt?: number,
      speaker?: string,
    ) {
      let window = windows.get(thread);
      if (window?.runId !== runId) {
        drop(thread);
        window = undefined;
      }
      const since = (heardAt ?? now().getTime()) - withinMs;
      const earlier = (window?.exchanges ?? [])
        .slice(-windowLimits.exchanges)
        .filter((exchange) => lastAt(exchange) >= since)
        .map(shown);
      let size = sizeOf(earlier);
      while (earlier.length > 0 && size > windowLimits.bytes) {
        size -= sizeOf(earlier.shift()) + 1;
      }
      const exchange: Exchange = {
        asked,
        at: now(),
        repliedAt: null,
        modelAnswer: false,
        tools: [],
        reply: null,
        cutOff: false,
        toolBytes: 0,
        baseBytes: 0,
      };
      // Leave room for the enclosing array and the longer cutOff value.
      exchange.baseBytes = sizeOf(shown(exchange)) + 2;
      if (window) {
        window.speaker ??= speaker;
        clearTimeout(window.timer);
        window.timer = expiring(thread);
        window.exchanges = [
          ...window.exchanges.slice(-windowLimits.exchanges + 1),
          exchange,
        ];
      } else {
        windows.set(thread, {
          runId,
          speaker,
          exchanges: [exchange],
          timer: expiring(thread),
        });
      }
      return { exchange, earlier };
    },

    /** Keeps a tool call as it starts; its answer goes in as it returns. */
    tool(exchange: Exchange, name: string, input: Record<string, unknown>) {
      const skip = () => {};
      if (exchange.tools.length >= earlierToolLimit) return skip;
      const room = windowLimits.bytes - exchange.baseBytes - exchange.toolBytes;
      let encoded: string;
      try {
        encoded = JSON.stringify({
          name,
          input,
          outcome: "too_long",
          isError: false,
        });
      } catch {
        // An input that cannot cross the socket cannot be replayed.
        return skip;
      }
      // Reserve space for the answer stub even while the call is still running.
      const bytes = Buffer.byteLength(encoded) + 1;
      if (bytes > room) return skip;
      const kept: KeptTool = {
        name,
        input: (JSON.parse(encoded) as EarlierToolCall).input,
        bytes,
      };
      exchange.toolBytes += bytes;
      exchange.tools.push(kept);
      return (answer: KeptAnswer | null) => {
        if (!exchange.tools.includes(kept)) return;
        const { text, isError } = answer ?? refused;
        kept.answer = { tooLong: true, isError };
        const answerBytes =
          name === "lights"
            ? windowLimits.lightsAnswerBytes
            : windowLimits.answerBytes;
        const keep = (text: string) => {
          const answered = { ...kept, answer: { text, isError } };
          const answeredBytes = sizeOf(toolShown(answered)) + 1;
          const extra = answeredBytes - bytes;
          if (
            exchange.baseBytes + exchange.toolBytes + extra >
            windowLimits.bytes
          )
            return false;
          kept.answer = answered.answer;
          kept.bytes = answeredBytes;
          exchange.toolBytes += extra;
          return true;
        };
        if (Buffer.byteLength(text) <= answerBytes && keep(text)) return;
        if (name === "lights") {
          const before = lightsBefore(text);
          if (before !== undefined) keep(before);
        }
      };
    },

    /**
     * Whether a thread's last exchange in the Assistant's current run had
     * a model reply within `withinMs` of the speaker's wake.
     */
    followsModel(
      thread: string,
      runId: number,
      withinMs: number,
      heardAt = now().getTime(),
    ) {
      const window = windows.get(thread);
      const last =
        window && window.runId === runId ? window.exchanges.at(-1) : undefined;
      if (!last?.modelAnswer || !last.repliedAt) return false;
      const age = heardAt - last.repliedAt.getTime();
      return age >= 0 && age <= withinMs;
    },

    /** Keeps the reply, making room by dropping tool entries if needed. */
    reply(exchange: Exchange, text: string, modelAnswer = false) {
      exchange.reply = text;
      exchange.repliedAt = now();
      exchange.modelAnswer = modelAnswer;
      exchange.baseBytes += sizeOf(text) - sizeOf(null);
      while (exchange.baseBytes + exchange.toolBytes > windowLimits.bytes) {
        const tool = exchange.tools.pop();
        if (!tool) break;
        exchange.toolBytes -= tool.bytes;
      }
    },

    /** Drops all the windows for a smart speaker that went. */
    dropSpeaker(speaker: string) {
      for (const [thread, window] of windows) {
        if (window.speaker === speaker) drop(thread);
      }
    },

    /** Drops every window: the Assistant stopped, or the core is stopping. */
    clear() {
      for (const thread of [...windows.keys()]) drop(thread);
    },
  };
}

export type RequestWindows = ReturnType<typeof createRequestWindows>;
