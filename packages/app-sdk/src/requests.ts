import { z } from "zod";

import { languageIds, type Language } from "./languages.js";

// A request: what someone types to Sanctum, or says to a smart speaker. The
// core opens a turn for it and hands it to Sanctum's Assistant, the
// household's one AI assistant, whose `requests` handler answers with
// `request.reply()`. Only that app may declare one: the core refuses it from
// any other. Where speech recognition is available, a spoken request reaches
// it as words and the reply can be played on the speaker.
//
// Requests belong to conversations, each by the id the core gives it, its
// thread. A chat starts a new one and sends its id with every request after;
// a smart speaker's request stays in the speaker's thread while it is asked
// again within 2 minutes. A newer request in the same thread takes over from
// one still running: the older one's signal aborts and its later calls are
// refused `turn_ended`. The newer one gets it in `earlier`, with the
// thread's other exchanges of the last 5 minutes, which the core keeps in
// memory only. The Assistant must not store them.

/** The app every request goes to. */
export const assistantAppId = "sanctum.assistant";

/** How long a request, or a reply, is at most. */
export const requestTextMaxLength = 2_000;
export const replyTextMaxLength = 4_000;

/**
 * A tool the Assistant called in an earlier exchange, with how it ended:
 * its answer, `too_long` for an answer left out to fit the window, or
 * `unknown` for one still running when a newer request cut the exchange off.
 */
export type EarlierToolCall = {
  name: string;
  input: Record<string, unknown>;
} & (
  | { outcome: "answered"; text: string; isError: boolean }
  | { outcome: "too_long"; isError: boolean }
  | { outcome: "unknown" }
);

/** One of the exchanges of the last 5 minutes where it was asked, oldest first. */
export type EarlierExchange = {
  /** What was asked. */
  asked: string;
  /** When, as an ISO 8601 time. */
  at: string;
  tools: EarlierToolCall[];
  /** The reply the Assistant gave, or null for none. */
  reply: string | null;
  /** Whether a newer request took over while it was still running. */
  cutOff: boolean;
};

/** Where a request was asked: on a smart speaker or a client, by its name. */
export type RequestFrom<
  Kind extends "speaker" | "client" = "speaker" | "client",
> = {
  kind: Kind;
  /** Such as Office Speaker or Kitchen Tablet. */
  name: string;
};

/** A room of the home, by the core's id and its name. */
export type RequestRoom = { id: string; name: string };

/** How a request came: said aloud, or typed. */
export const requestHows = ["spoken", "typed"] as const;
export type RequestHow = (typeof requestHows)[number];

/** A request before the core adds its earlier exchanges. */
export type AssistantRequestInput = {
  text: string;
  language: Language;
  /**
   * Said aloud or typed, whether to a smart speaker or a screen, so the
   * reply's words suit how it will be heard or read.
   */
  how: RequestHow;
  /** The conversation it belongs to, by the id the core gave it. */
  thread: string;
} & (
  | { from: RequestFrom<"client">; room: null }
  | {
      from: RequestFrom<"speaker">;
      /**
       * The speaker's room in Devices, or null if it is unassigned.
       * A request for "the lights" means this room's unless it names another.
       */
      room: RequestRoom | null;
    }
);

/** What a request carries to the Assistant. */
export type AssistantRequest = AssistantRequestInput & {
  /** The last exchanges where it was asked, up to 6 and 32 KB, oldest first. */
  earlier: EarlierExchange[];
};

/** One answer a question back offers, such as Desk Lamp in the Office. */
export type RequestAskOption = {
  label: string;
  /** What tells it apart where its label alone doesn't, such as its room. */
  detail?: string;
};

/** A follow-up question from the Assistant and the answers it offers. */
export type RequestAsk = {
  /** The question alone, such as "Which lamp?". */
  question: string;
  /** Why it asks, in one line, where that helps. */
  detail?: string;
  /** Whether more than one answer may be picked. */
  several: boolean;
  /** Two to five answers, in the order to show them. */
  options: RequestAskOption[];
};

/** The most answers a question back offers; with more, it asks in words. */
export const askOptionsMax = 5;

/**
 * The Assistant's answer to a request, in words. Words that only confirm an
 * action that worked, such as "Turned off the Office lights", are a
 * `confirmation`: a client shows them, and where spoken replies are available
 * a speaker can play a success chime in their place. Words that say something
 * it tried didn't work, such as lights that didn't answer, are a `problem`:
 * a speaker plays the error chime before them. With both flags set, the
 * error chime replaces the words when it can play. Omit `confirmation`
 * when the speaker should say the problem details. A reply that asks back
 * says its question in `text` and its answers in `ask`, without a
 * confirmation chime in place of the words.
 */
export type RequestReply = {
  text: string;
  problem?: boolean;
} & (
  | { confirmation?: boolean; ask?: undefined }
  | { confirmation?: false; ask: RequestAsk }
);

/**
 * Why a request ended: its handler was `done`, a newer request in its
 * thread took over, someone stopped it, its time ran out, the Assistant
 * wasn't there to answer or the speaker disconnected, the home's limits
 * held it back, or it failed.
 */
export const requestEnds = [
  "done",
  "taken_over",
  "stopped",
  "timed_out",
  "unavailable",
  "limited",
  "failed",
] as const;
export type RequestEnd = (typeof requestEnds)[number];

/**
 * Every screen hears `taken` first and `ended` last. Between them, milestones
 * are optional and go out as they happen: `asking` at the first model call,
 * `working` after 5 s without a reply, `acting` at the first device change,
 * and `reply` when the Assistant answers.
 */
export type RequestEvent =
  | {
      kind: "taken";
      text: string;
      how: RequestHow;
      from: RequestFrom;
      /** When, as an ISO 8601 time. */
      at: string;
    }
  | {
      kind: "asking";
      /** The model's name, such as Qwen3 8B. */
      model: string;
    }
  | { kind: "working" }
  | { kind: "acting" }
  | { kind: "reply"; reply: RequestReply }
  | { kind: "ended"; why: RequestEnd };

/** A request as the handler gets it: its words, and how to answer them. */
export type AssistantRequestCall = AssistantRequest & {
  /** Answers it, once; the household's words go back to whoever asked. */
  reply(reply: RequestReply): Promise<void>;
  /**
   * Aborts when the request ends before the handler does: a newer request
   * in its thread took over, someone stopped it, the speaker went, the
   * Assistant stopped, or time ran out.
   * The core refuses its later calls `turn_ended`.
   */
  signal: AbortSignal;
};

/** A tool call from the Assistant, in a live request or its history. */
export const aiToolCallSchema = z.strictObject({
  name: z.string().min(1).max(64),
  input: z.record(z.string(), z.unknown()),
});

export const earlierToolLimit = 512;

export const earlierExchangeSchema = z.strictObject({
  asked: z.string().max(requestTextMaxLength),
  at: z.iso.datetime(),
  tools: z
    .array(
      z.discriminatedUnion("outcome", [
        aiToolCallSchema.extend({
          outcome: z.literal("answered"),
          text: z.string(),
          isError: z.boolean(),
        }),
        aiToolCallSchema.extend({
          outcome: z.literal("too_long"),
          isError: z.boolean(),
        }),
        aiToolCallSchema.extend({ outcome: z.literal("unknown") }),
      ]),
    )
    .max(earlierToolLimit),
  reply: z.string().max(replyTextMaxLength).nullable(),
  cutOff: z.boolean(),
}) satisfies z.ZodType<EarlierExchange>;

const nameSchema = z.string().min(1).max(128);

export const assistantPromptSchema = z.strictObject({
  text: z.string().trim().min(1).max(requestTextMaxLength),
  language: z.enum(languageIds),
});

/** A thread's id, as the core gives it. */
export const threadIdSchema = z.uuid();

const requestWordsSchema = assistantPromptSchema.extend({
  how: z.enum(requestHows),
  thread: threadIdSchema,
  earlier: z.array(earlierExchangeSchema).max(6),
});

export const assistantRequestSchema = z.union([
  requestWordsSchema.extend({
    room: z.null(),
    from: z.strictObject({ kind: z.literal("client"), name: nameSchema }),
  }),
  requestWordsSchema.extend({
    room: z.strictObject({ id: nameSchema, name: nameSchema }).nullable(),
    from: z.strictObject({ kind: z.literal("speaker"), name: nameSchema }),
  }),
]) satisfies z.ZodType<AssistantRequest>;

type WithoutThread<Request> = Request extends AssistantRequest
  ? Omit<Request, "how" | "thread">
  : never;

/** A request as a runner before protocol 39 takes it, without how or its thread. */
export type UnthreadedAssistantRequest = WithoutThread<AssistantRequest>;

/** A request as a runner before protocol 26 takes it, by the client's name. */
export type EarlierAssistantRequest = Omit<
  AssistantRequest,
  "room" | "from" | "earlier" | "how" | "thread"
> & { clientName: string; earlier?: EarlierExchange[] };

const askWordsSchema = z.string().trim().min(1).max(200);

export const requestAskSchema = z.strictObject({
  question: askWordsSchema,
  detail: askWordsSchema.optional(),
  several: z.boolean(),
  options: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1).max(128),
        detail: z.string().trim().min(1).max(128).optional(),
      }),
    )
    .min(2)
    .max(askOptionsMax),
}) satisfies z.ZodType<RequestAsk>;

/** A reply before protocol 39, without a follow-up question. */
export const unstructuredRequestReplySchema = z.strictObject({
  text: z.string().trim().min(1).max(replyTextMaxLength),
  confirmation: z.boolean().optional(),
  problem: z.boolean().optional(),
});

export const requestReplySchema = z.union([
  unstructuredRequestReplySchema.extend({ ask: z.undefined().optional() }),
  unstructuredRequestReplySchema.extend({
    ask: requestAskSchema,
    confirmation: z.literal(false).optional(),
  }),
]) satisfies z.ZodType<RequestReply>;
