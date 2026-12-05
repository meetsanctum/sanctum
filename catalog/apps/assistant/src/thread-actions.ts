import {
  defineAction,
  modelPlaces,
  requestAskSchema,
  requestStepsSchema,
  unstructuredRequestReplySchema,
  requestTextMaxLength,
  threadIdSchema,
  type AppContext,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import { cursorPattern, type Threads } from "./threads.js";
import { inEachLanguage } from "./words.js";

// The household's conversations for every screen, through the core's
// routes: list them, read one, archive or delete one, or delete them all.
// Going on in one is a request in its thread. None is offered to AI agents:
// what was said stays between the household and the Assistant.

const threadShape = z.object({
  id: z.string(),
  title: z.string(),
  from: z.enum(["speaker", "client"]),
  startedAt: z.string(),
  lastAt: z.string(),
  archived: z.boolean(),
  source: z.string().nullable(),
});

const exchangeShape = z.object({
  id: z.number().int(),
  asked: z.string().max(requestTextMaxLength),
  at: z.string(),
  how: z.enum(["spoken", "typed"]),
  from: z.string(),
  answeredIn: z.enum(modelPlaces),
  model: z.string().nullable(),
  // With what it did, step by step, where it kept that.
  reply: z
    .union([
      unstructuredRequestReplySchema.extend({
        steps: requestStepsSchema.optional(),
      }),
      unstructuredRequestReplySchema.extend({
        steps: requestStepsSchema.optional(),
        ask: requestAskSchema,
        confirmation: z.literal(false).optional(),
      }),
    ])
    .nullable(),
  cutOff: z.boolean(),
});

/** A thread as a list shows it. */
export type AssistantThread = z.infer<typeof threadShape>;
/** An exchange as a conversation shows it. */
export type AssistantExchange = z.infer<typeof exchangeShape>;

const threadInput = z.object({ thread: threadIdSchema.toLowerCase() });

/** The thread actions, each over the app's database as its call has it. */
export function threadActions(store: (ctx: AppContext) => Threads) {
  return [
    defineAction({
      id: "assistant.threads",
      title: inEachLanguage((words) => words.threadsAction),
      tier: "read",
      input: z.object({
        archived: z.boolean().default(false),
        after: z.string().regex(cursorPattern).optional(),
      }),
      output: z.object({
        threads: z.array(threadShape),
        archivedCount: z.number().int(),
        next: z.string().nullable(),
      }),
      run: (ctx, input) => store(ctx).list(input),
    }),
    defineAction({
      id: "assistant.thread",
      title: inEachLanguage((words) => words.threadAction),
      tier: "read",
      input: threadInput.extend({
        before: z.number().int().positive().optional(),
      }),
      output: z.object({
        thread: threadShape,
        exchanges: z.array(exchangeShape),
        before: z.number().int().nullable(),
      }),
      run: (ctx, input) => store(ctx).read(input),
    }),
    defineAction({
      id: "assistant.archiveThread",
      title: inEachLanguage((words) => words.archiveThreadAction),
      tier: "write",
      input: threadInput.extend({ archived: z.boolean() }),
      output: threadShape,
      run: (ctx, input) => store(ctx).archive(input),
    }),
    defineAction({
      id: "assistant.deleteThread",
      title: inEachLanguage((words) => words.deleteThreadAction),
      tier: "destructive",
      input: threadInput,
      output: z.object({}),
      async run(ctx, input) {
        await store(ctx).delete(input);
        return {};
      },
    }),
    defineAction({
      id: "assistant.deleteThreads",
      title: inEachLanguage((words) => words.deleteThreadsAction),
      tier: "destructive",
      input: z.object({}),
      output: z.object({ deleted: z.number().int() }),
      async run(ctx) {
        return { deleted: await store(ctx).deleteAll() };
      },
    }),
  ];
}
