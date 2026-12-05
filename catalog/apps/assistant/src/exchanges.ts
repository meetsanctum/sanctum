import {
  capabilityOf,
  type AiToolAnswer,
  type ModelPlace,
} from "@meetsanctum/app-sdk";

// One exchange of a thread as the model gets it again: what was asked, the
// tools called with their answers, and the reply. Each exchange is kept
// within 32 KB as it happens, so one a newer request cut off still says what
// it had done, and the six latest fit what a model is given. A tool's answer
// over 4 KB is kept as a stub, except the lights tool's, whose answer up to
// 8,000 bytes holds each light's state before, which putting things back
// reads; a larger one keeps only those states.

export const exchangeLimits = {
  /** How many earlier exchanges a request gets. */
  exchanges: 6,
  /** How large they may be together, and each on its own, as JSON. */
  bytes: 32 * 1024,
  /** A tool's answer larger than this is kept as a stub. */
  answerBytes: 4 * 1024,
  /** A full Lights answer is kept up to this size. */
  lightsAnswerBytes: 8_000,
  /** The most tool calls an exchange keeps. */
  tools: 512,
};

/**
 * A tool the Assistant called, with how it ended: its answer, `too_long`
 * for an answer left out to fit, or `unknown` for one still running when a
 * newer request cut the exchange off.
 */
export type KeptTool = {
  name: string;
  input: Record<string, unknown>;
} & (
  | { outcome: "answered"; text: string; isError: boolean }
  | { outcome: "too_long"; isError: boolean }
  | { outcome: "unknown" }
);

/** An earlier exchange of the thread, oldest first, as the model gets it. */
export type EarlierExchange = {
  asked: string;
  /** When, as an ISO 8601 time. */
  at: string;
  tools: KeptTool[];
  /** The reply's words, or null for none. */
  reply: string | null;
  /** Whether a newer request took over while it was still running. */
  cutOff: boolean;
  /** Where the home's model was as it was asked. */
  answeredIn: ModelPlace;
};

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

export const sizeOf = (value: unknown) => bytesOf(JSON.stringify(value));

const lightState = capabilityOf("light").state;

/** The lights tool's answer, cut to each light's state before. */
function lightsBefore(text: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return;
  }
  if (typeof parsed !== "object" || parsed === null) return;
  const { lights, error, what } = parsed as Record<string, unknown>;
  if (!Array.isArray(lights)) return;
  // Each light by its name too, which the Assistant says where ids aren't
  // said. One that doesn't read this way is left out, not the whole batch.
  const changed = lights.flatMap((light: unknown) => {
    if (typeof light !== "object" || light === null) return [];
    const { device, capability, name, before } = light as Record<
      string,
      unknown
    >;
    if (typeof device !== "string" || typeof capability !== "string") {
      return [];
    }
    if (!lightState.safeParse(before).success) return [];
    return [
      {
        device,
        capability,
        ...(typeof name === "string" ? { name } : {}),
        before,
      },
    ];
  });
  if (changed.length === 0) return;
  return JSON.stringify({
    ...(typeof error === "string" ? { error } : {}),
    ...(typeof what === "string" ? { what } : {}),
    lights: changed,
  });
}

/** One exchange as it happens, kept within its bytes. */
export function createExchange(base: Omit<EarlierExchange, "tools">) {
  const exchange: EarlierExchange = { ...base, tools: [] };
  // Each tool's bytes as it's kept.
  const toolBytes = new Map<KeptTool, number>();
  let toolsBytes = 0;
  // Room for the enclosing array and the longer cutOff value.
  let baseBytes = sizeOf(exchange) + 2;

  return {
    exchange,

    /** Keeps a tool call as it starts; its answer goes in as it returns. */
    tool(name: string, input: Record<string, unknown>) {
      const skip = () => {};
      if (exchange.tools.length >= exchangeLimits.tools) return skip;
      const room = exchangeLimits.bytes - baseBytes - toolsBytes;
      let encoded: string;
      try {
        // Room for the answer's stub while the call is still running.
        encoded = JSON.stringify({
          name,
          input,
          outcome: "too_long",
          isError: false,
        });
      } catch {
        // An input that can't be written down can't be given again.
        return skip;
      }
      const bytes = sizeOf(JSON.parse(encoded)) + 1;
      if (bytes > room) return skip;
      const kept: KeptTool = {
        name,
        input: (JSON.parse(encoded) as { input: Record<string, unknown> })
          .input,
        outcome: "unknown",
      };
      toolBytes.set(kept, bytes);
      toolsBytes += bytes;
      exchange.tools.push(kept);
      return (answer: AiToolAnswer | null) => {
        const index = exchange.tools.indexOf(kept);
        if (index < 0) return;
        const { text, isError } = answer ?? {
          text: "The call was refused.",
          isError: true,
        };
        const stub: KeptTool = {
          name,
          input: kept.input,
          outcome: "too_long",
          isError,
        };
        exchange.tools[index] = stub;
        toolBytes.delete(kept);
        toolBytes.set(stub, bytes);
        const keep = (text: string) => {
          const answered: KeptTool = {
            name,
            input: kept.input,
            outcome: "answered",
            text,
            isError,
          };
          const answeredBytes = sizeOf(answered) + 1;
          const extra = answeredBytes - bytes;
          if (baseBytes + toolsBytes + extra > exchangeLimits.bytes) {
            return false;
          }
          exchange.tools[index] = answered;
          toolBytes.delete(stub);
          toolBytes.set(answered, answeredBytes);
          toolsBytes += extra;
          return true;
        };
        const answerBytes =
          name === "lights"
            ? exchangeLimits.lightsAnswerBytes
            : exchangeLimits.answerBytes;
        if (bytesOf(text) <= answerBytes && keep(text)) return;
        if (name === "lights") {
          const before = lightsBefore(text);
          if (before !== undefined) keep(before);
        }
      };
    },

    /** Keeps the reply, making room by dropping the last tools if needed. */
    reply(text: string) {
      baseBytes += sizeOf(text) - sizeOf(exchange.reply);
      exchange.reply = text;
      while (baseBytes + toolsBytes > exchangeLimits.bytes) {
        const tool = exchange.tools.pop();
        if (!tool) break;
        toolsBytes -= toolBytes.get(tool) ?? 0;
        toolBytes.delete(tool);
      }
    },
  };
}

export type Exchange = ReturnType<typeof createExchange>;

/**
 * The latest exchanges that fit together, oldest first: at most six, within
 * 32 KB, dropping the oldest first.
 */
export function latestFitting(
  newestFirst: readonly EarlierExchange[],
): EarlierExchange[] {
  const earlier = newestFirst.slice(0, exchangeLimits.exchanges).reverse();
  let size = sizeOf(earlier);
  while (earlier.length > 0 && size > exchangeLimits.bytes) {
    size -= sizeOf(earlier.shift()) + 1;
  }
  return earlier;
}
