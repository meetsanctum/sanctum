import { homeClock } from "@meetsanctum/app-sdk/clock";
import {
  type AiToolAnswer,
  type AiToolRefusal,
  type AssistantRequestCall,
  type EarlierExchange,
  type ModelAnswer,
  type ModelAnswerPiece,
  type ModelQuestion,
  type ModelSourceShown,
  type ModelTool,
  type RequestContext,
  type SpeechLanguage,
  type RequestHow,
  type RequestReply,
} from "@meetsanctum/app-sdk";

import { app } from "../src/index.js";

// The Assistant answering requests in a turn, against tools that answer as
// the core's do: home_overview's names and ids, the lights tool's outcome
// for each light.

export const overview = {
  agent: { name: "Assistant" },
  floors: [{ id: "floor-ground", name: "Ground Floor", level: 0 }],
  rooms: [
    { id: "room-office", name: "Office", floorId: "floor-ground" },
    { id: "room-kitchen", name: "Kitchen", floorId: "floor-ground" },
  ],
  zones: [],
  devices: [
    {
      id: "device-desk",
      name: "Desk Lamp",
      roomId: "room-office",
      availability: "online",
      capabilities: [{ id: "light", kind: "light" }],
    },
    {
      id: "device-plug",
      name: "Kettle",
      roomId: "room-kitchen",
      availability: "online",
      capabilities: [{ id: "switch", kind: "switch" }],
    },
  ],
  notAllowed: [],
};

// The home's moods, as the entities tool lists them for AI agents.
export const mood = (key: string, name: string, placeId: string) => ({
  app: "sanctum.moods",
  appName: "Moods",
  key,
  type: "mood",
  name,
  state: { placeId, icon: "moon", name, order: 0, active: false },
});
export const moods = [
  mood("office-evening", "Evening", "room-office"),
  mood("kitchen-evening", "Evening", "room-kitchen"),
  mood("kitchen-dinner", "Dinner", "room-kitchen"),
];

export const json = (value: unknown): AiToolAnswer => ({
  text: JSON.stringify(value),
  isError: false,
});

/** A tool's refusal: English for a model, which the Assistant never says. */
export const refused = (refusal: AiToolRefusal): AiToolAnswer => ({
  text: "The tool's own words, for a model.",
  isError: true,
  refusal,
});

export const lit = (name: string, result = "sent", why?: string) => ({
  device: `device-${name}`,
  capability: "light",
  name,
  result,
  ...(why ? { why } : {}),
  state: null,
});

/** A model's answer that ends as it should: done, or with its tool calls. */
export const answer = (
  ...pieces: (string | { tool: string; input: unknown; id?: string })[]
): ModelAnswerPiece[] => {
  const parts = pieces.map((piece, index): ModelAnswerPiece =>
    typeof piece === "string"
      ? { type: "text", text: piece }
      : {
          type: "tool",
          id: piece.id ?? `call-${index}`,
          name: piece.tool,
          input: piece.input,
        },
  );
  const calls = parts.some(({ type }) => type === "tool");
  return [
    ...parts,
    {
      type: "end",
      stop: calls ? "tool" : "done",
      tokens: { read: 100, written: 10 },
    },
  ];
};

export const chosenModel: ModelSourceShown = {
  name: "Office Mac",
  model: "Qwen3 8B",
  inHome: true,
};

/** The home's model: each answer, in order, and what it was asked. */
export type FakeModel = {
  source?: ModelSourceShown | null | Error;
  answers?: (ModelAnswerPiece[] | Error | ModelAnswer)[];
  /** Filled with each question, as it was asked. */
  asked?: ModelQuestion[];
};

function modelAnswer(
  pieces: ModelAnswerPiece[] | Error | ModelAnswer,
): ModelAnswer {
  if (!Array.isArray(pieces) && !(pieces instanceof Error)) return pieces;
  return {
    async *[Symbol.asyncIterator]() {
      if (pieces instanceof Error) throw pieces;
      yield* pieces;
    },
    text: async () => "",
    cancel: async () => {},
  };
}

type Tools = Record<
  string,
  (input: Record<string, unknown>) => AiToolAnswer | Promise<AiToolAnswer>
>;

export async function ask(
  text: string,
  options: {
    language?: SpeechLanguage;
    from?: "speaker" | "client";
    /** Said aloud or typed: aloud on a speaker, typed on a screen, unless given. */
    how?: RequestHow;
    room?: { id: string; name: string } | null;
    tools?: Tools;
    aborted?: boolean;
    /** No model unless said. */
    model?: FakeModel;
    earlier?: EarlierExchange[];
    aiTools?: ModelTool[];
    /** Its request's, to end it while it runs. */
    controller?: AbortController;
  } = {},
) {
  const calls: { name: string; input: Record<string, unknown> }[] = [];
  const answers = [...(options.model?.answers ?? [])];
  const tools: Tools = {
    home_overview: () => json(overview),
    lights: () => json({ lights: [lit("Desk Lamp")] }),
    entities: () => json({ entities: moods }),
    run: () => json({ type: "mood", result: { switched: 2, failed: [] } }),
    ...options.tools,
  };
  const ctx = {
    clock: async () =>
      homeClock({
        timeZone: "Europe/Zurich",
        now: () => new Date("2026-12-03T13:05:00Z"),
      }),
    models: {
      source: async () => {
        const source = options.model?.source;
        if (source instanceof Error) throw source;
        return source === undefined
          ? options.model
            ? chosenModel
            : null
          : source;
      },
      answer: (question: ModelQuestion) => {
        // A copy: the Assistant adds to its messages after asking.
        options.model?.asked?.push({
          ...question,
          messages: [...question.messages],
        });
        const next = answers.shift();
        if (!next) throw new Error("The model was asked more than expected");
        return modelAnswer(next);
      },
    },
    ai: {
      list: async () => options.aiTools ?? [],
      call: async (name: string, input: Record<string, unknown> = {}) => {
        calls.push({ name, input });
        return tools[name]!(input);
      },
    },
  } as unknown as RequestContext;
  const replies: RequestReply[] = [];
  const controller = options.controller ?? new AbortController();
  if (options.aborted) controller.abort();
  const from = options.from ?? "speaker";
  const request = {
    text,
    language: options.language ?? "en",
    how: options.how ?? (from === "speaker" ? "spoken" : "typed"),
    thread: "00000000-0000-4000-8000-000000000001",
    earlier: options.earlier ?? [],
    ...(from === "speaker"
      ? {
          from: { kind: "speaker", name: "Office Speaker" },
          room:
            options.room === undefined
              ? { id: "room-office", name: "Office" }
              : options.room,
        }
      : { from: { kind: "client", name: "Kitchen Tablet" }, room: null }),
    signal: controller.signal,
    reply: async (reply: RequestReply) => void replies.push(reply),
  } as AssistantRequestCall;
  await app.requests!(ctx, request);
  return { calls, replies };
}
