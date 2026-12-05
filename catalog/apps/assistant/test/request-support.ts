import { homeClock } from "@meetsanctum/app-sdk/clock";
import {
  assistantAppId,
  createAppContext,
  type AiToolAnswer,
  type AiToolRefusal,
  type AppContext,
  type AppDefinition,
  type AppSettings,
  type AssistantRequestCall,
  type CoreCalls,
  type ModelAnswer,
  type ModelAnswerPiece,
  type ModelQuestion,
  type ModelSourceShown,
  type ModelTool,
  type RequestContext,
  type SpeechLanguage,
  type RequestHow,
  type RequestReply,
  type RequestStep,
} from "@meetsanctum/app-sdk";

import { createTestStorage } from "@meetsanctum/app-testkit";
import { fileURLToPath } from "node:url";
import { afterEach } from "vitest";

import type { EarlierExchange } from "../src/exchanges.js";
import { createAssistantApp } from "../src/index.js";
import { exchanges, threads } from "../src/schema.js";

// The Assistant answering requests in a turn, against tools that answer as
// the core's do: home_overview's names and ids, the lights tool's outcome
// for each light. It runs started, with its own database in memory.

/** The time the tests' home has: 13:05 in Zurich, on 3 December 2026. */
export const testNow = Date.parse("2026-12-03T13:05:00Z");

/** The core's history key for these requests. */
export const testHistoryKey = "00000000-0000-4000-8000-000000000003";

/** The thread tests' requests go in, unless they say another. */
export const testThread = "00000000-0000-4000-8000-000000000001";

const running: { app: AppDefinition; ctx: AppContext; close: () => void }[] =
  [];
afterEach(async () => {
  for (const { app, ctx, close } of running.splice(0)) {
    await app.stop?.(ctx, { reason: "off" });
    close();
  }
});

export type StartedAssistant = Awaited<ReturnType<typeof startAssistant>>;

/** The Assistant started on a database of its own, as the core starts it. */
export async function startAssistant(
  options: { now?: () => number; settings?: AppSettings } = {},
) {
  const storage = createTestStorage({
    migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)),
  });
  const app = createAssistantApp({ now: options.now ?? (() => testNow) });
  const logs: string[] = [];
  const core = {
    query: storage.query,
    settings: async () => options.settings ?? {},
    log: (message: string) => void logs.push(message),
  } as unknown as CoreCalls;
  const ctx = createAppContext({
    appId: assistantAppId,
    actor: { kind: "app", id: assistantAppId },
    core,
    app,
  });
  await app.start!(ctx, { reason: "started" });
  running.push({ app, ctx, close: () => storage.close() });
  return { app, ctx, db: ctx.storage.db, logs };
}

/** An earlier exchange, answered in the home unless it says otherwise. */
export type KeptExchange = Omit<EarlierExchange, "answeredIn"> &
  Partial<Pick<EarlierExchange, "answeredIn">>;

/** Earlier exchanges of a thread, as the Assistant would have kept them. */
export async function keep(
  assistant: StartedAssistant,
  earlier: KeptExchange[],
  thread = testThread,
) {
  const first = earlier[0];
  if (!first) return;
  await assistant.db
    .insert(threads)
    .values({
      id: thread,
      title: first.asked,
      from: "client",
      startedAt: Date.parse(first.at),
      lastAt: Date.parse(earlier.at(-1)!.at),
    })
    .onConflictDoNothing();
  for (const exchange of earlier) {
    await assistant.db.insert(exchanges).values({
      threadId: thread,
      historyKey: testHistoryKey,
      asked: exchange.asked,
      at: Date.parse(exchange.at),
      how: "typed",
      fromName: "Kitchen Tablet",
      answeredIn: exchange.answeredIn ?? "local",
      tools: exchange.tools,
      reply: exchange.reply === null ? null : { text: exchange.reply },
      cutOff: exchange.cutOff,
    });
  }
}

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

type AskOptions = Parameters<typeof asked>[1];

/** What it called, and what it replied, without the steps its reply listed. */
export async function ask(text: string, options: AskOptions = {}) {
  const { calls, replies } = await asked(text, options);
  return { calls, replies };
}

/** What it replied, with the steps its reply listed and each list as it went. */
export const askForSteps = asked;

async function asked(
  text: string,
  options: {
    language?: SpeechLanguage;
    from?: "speaker" | "client";
    /** Said aloud or typed: aloud on a speaker, typed on a screen, unless given. */
    how?: RequestHow;
    room?: { id: string; name: string } | null;
    tools?: Tools;
    aborted?: boolean;
    /** Delivery to the caller, which may fail if the request ended. */
    reply?: (reply: RequestReply) => Promise<void>;
    /** No model unless said. */
    model?: FakeModel;
    /** Exchanges kept in its thread before it. */
    earlier?: KeptExchange[];
    aiTools?: ModelTool[];
    /** Its request's, to end it while it runs. */
    controller?: AbortController;
    /** A started Assistant to ask, such as for a thread's next request. */
    assistant?: StartedAssistant;
    thread?: string;
    historyKey?: string | null;
    /** The model source its conversation chose, by the core's id. */
    source?: string;
    /** The Assistant's clock, for one it starts. */
    now?: () => number;
  } = {},
) {
  const assistant =
    options.assistant ?? (await startAssistant({ now: options.now }));
  const thread = options.thread ?? testThread;
  await keep(assistant, options.earlier ?? [], thread);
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
  // The steps its reply listed, and each list it gave as it went.
  let steps: RequestStep[] | undefined;
  const progress: RequestStep[][] = [];
  const controller = options.controller ?? new AbortController();
  if (options.aborted) controller.abort();
  const from = options.from ?? "speaker";
  const request = {
    text,
    language: options.language ?? "en",
    how: options.how ?? (from === "speaker" ? "spoken" : "typed"),
    thread,
    historyKey:
      options.historyKey === null
        ? undefined
        : (options.historyKey ?? testHistoryKey),
    ...(options.source ? { source: options.source } : {}),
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
    reply: async (reply: RequestReply) => {
      await options.reply?.(reply);
      const { steps: listed, ...words } = reply;
      steps = listed;
      replies.push(words);
    },
    progress: async (list: RequestStep[]) => {
      progress.push(list);
    },
  } as AssistantRequestCall;
  await assistant.app.requests!(ctx, request);
  return { calls, replies, steps, progress };
}
