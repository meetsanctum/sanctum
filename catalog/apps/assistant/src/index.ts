import {
  aiAssistantPermission,
  assistantAppId,
  defineAction,
  defineApp,
  modelSourceShownSchema,
  modelsUsePermission,
  placesReadPermission,
  readPermission,
  type AppContext,
  type AppDefinition,
  type RequestContext,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import { answerRequest } from "./requests.js";
import { createSteps, type Steps } from "./steps.js";
import { notUnderstood, sentences } from "./sentences.js";
import { keepingOf } from "./keeping.js";
import { assistantSettings } from "./settings.js";
import { threadActions } from "./thread-actions.js";
import { createThreads, type Recording, type Threads } from "./threads.js";
import { inEachLanguage } from "./words.js";

export type { AssistantExchange, AssistantThread } from "./thread-actions.js";

// Sanctum's Assistant: the household's one assistant, which answers what
// someone says to a smart speaker or types to Sanctum. It knows its own
// sentences, in English and German, and does what they ask through the
// tools every AI agent gets: lights on, off, brighter, dimmer, to a
// brightness, a white or a colour, for the speaker's room, a room, a floor,
// a light or the whole home; and a room's mood by its name. Anything else
// goes to the home's AI model, when the household chose one. It keeps the
// household's conversations, each request an exchange of its thread
// (threads.ts), which the model reads to follow on. Its page is in ./ui.

const modelShape = z.object({
  source: modelSourceShownSchema.nullable(),
});

/** The home's AI model as the Assistant's page shows it, or null for none. */
export type AssistantModel = z.infer<typeof modelShape>;

// Which model answers what the sentences don't, and where, for its page.
const model = defineAction({
  id: "assistant.model",
  title: inEachLanguage((words) => words.modelAction),
  tier: "read",
  input: z.object({}),
  output: modelShape,
  async run(ctx) {
    return { source: await ctx.models.source() };
  },
});

// How often threads are archived and deleted as the settings say.
const tidyEveryMs = 24 * 60 * 60_000;

/**
 * The request's context with each tool call and each question to the model
 * written down in its exchange, and listed as a step of what it does.
 */
function recordingContext(
  ctx: RequestContext,
  recording: Recording,
  steps: Steps,
  model: string | undefined,
): RequestContext {
  const ai: RequestContext["ai"] = {
    async list() {
      const tools = await ctx.ai.list();
      steps.tools(tools);
      return tools;
    },
    async call(name, input = {}) {
      const answered = recording.tool(name, input);
      const done = steps.tool(name, input);
      try {
        const answer = await ctx.ai.call(name, input);
        answered(answer);
        done(answer);
        return answer;
      } catch (error) {
        answered(null);
        done(null);
        throw error;
      }
    },
  };
  const models: RequestContext["models"] = {
    source: () => ctx.models.source(),
    answer(question) {
      if (model) recording.asked(model);
      const answer = ctx.models.answer(question);
      const thought = steps.thinking();
      // It thinks until its answer ends, however that's read.
      return {
        async *[Symbol.asyncIterator]() {
          try {
            yield* answer;
          } finally {
            thought();
          }
        },
        async text() {
          try {
            return await answer.text();
          } finally {
            thought();
          }
        },
        async cancel() {
          thought();
          await answer.cancel();
        },
      };
    },
  };
  return Object.create(ctx, {
    ai: { value: ai },
    models: { value: models },
  }) as RequestContext;
}

/** The Assistant, with its own clock for its threads' times. */
export function createAssistantApp(
  options: { now?: () => number } = {},
): AppDefinition {
  // Opened as the app starts, which every request waits for.
  let threads: Threads | undefined;
  let tidying: ReturnType<typeof setInterval> | undefined;
  const store = (ctx: AppContext) => createThreads(ctx.storage.db, options);

  return defineApp({
    id: assistantAppId,
    name: inEachLanguage((words) => words.name),
    // 0.2.0: its page, which lists the smart speakers by room.
    // 0.2.1: optional choices in sentences as speech recognition reads them.
    // 0.3.0: a room's mood, by its name.
    // 0.3.1: lights a brightness leaves off are not said to be missed.
    // 0.3.2: lights a room's rule keeps off are not said to be missed.
    // 0.4.0: no language of its own: Household sets the home's, and its page
    // shows it and links there.
    // 0.5.0: whites and colours, as a room's Lights tile sets them.
    // 0.5.1: quicker sentence matching, with expressions kept for the home's names.
    // 0.8.0: repeats spoken requests that match no command.
    // 0.8.1: answers in whole sentences.
    // 0.9.0: anything else goes to the home's AI model.
    // 0.10.0: its page shows the AI model and opens AI Models.
    // 0.10.1: the model acts on a wish for a look, without asking first.
    // 0.11.0: its manifest and page in English and German.
    // 0.11.1: asks for the core whose app API takes words in more than one language.
    // 0.11.2: shows the model the input of a call that wasn't a JSON object,
    // and takes the model's "Fertig." as done.
    // 0.11.3: tells the model how to reply in clearer rules, names Settings'
    // pages in German in German replies, and says "Done." in the request's
    // language.
    // 0.11.4: the model calls the tool whatever's switched off, and says
    // something is switched off only when a tool refused it.
    // 0.11.5: gives the model a capability's id and kind apart.
    // 0.12.0: keeps the household's conversations, with actions to list,
    // read, archive and delete them and settings for how long.
    // 0.12.1: marks a question back without answers to pick as a question,
    // so a smart speaker listens again after it.
    // 0.13.0: lists what it does for a request, step by step, as it goes
    // and with its reply.
    // 0.14.0: keeps the model source a conversation chose with its thread,
    // and its page says Local or Cloud.
    version: "0.14.0",
    core: "^2.5.0",
    summary: inEachLanguage((words) => words.summary),
    icon: { glyph: "message-circle-more", color: "iris" },
    pages: ["main", "setup"],
    permissions: [
      {
        id: aiAssistantPermission,
        reason: inEachLanguage((words) => words.controlReason),
        needed: true,
      },
      {
        id: modelsUsePermission,
        reason: inEachLanguage((words) => words.modelsReason),
        needed: true,
      },
      {
        id: readPermission("audio"),
        reason: inEachLanguage((words) => words.speakersReason),
        needed: true,
      },
      {
        id: placesReadPermission,
        reason: inEachLanguage((words) => words.placesReason),
        needed: true,
      },
    ],
    settings: assistantSettings,
    migrations: "migrations",
    actions: [model, ...threadActions(store)],
    events: [],
    sentences,
    notUnderstood,
    async start(ctx) {
      threads = createThreads(ctx.storage.db, options);
      const opened = threads;
      const tidy = async () => {
        try {
          await opened.tidy(keepingOf(await ctx.settings.get()));
        } catch (error) {
          ctx.log(
            `Conversations could not be tidied: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      };
      await tidy();
      tidying = setInterval(() => void tidy(), tidyEveryMs);
      tidying.unref?.();
    },
    async stop() {
      clearInterval(tidying);
      tidying = undefined;
      threads = undefined;
    },
    async requests(ctx, request) {
      if (!threads) throw new Error("The Assistant hasn't started");
      const source = await ctx.models.source().catch(() => null);
      const recording = await threads.begin(request, source);
      // What it does, for every screen showing the request, as it goes.
      let replied = false;
      const steps = createSteps({
        language: request.language,
        now: options.now,
        onChange(list) {
          if (replied || request.signal.aborted) return;
          void request.progress(list).catch(() => undefined);
        },
      });
      try {
        const reply = await answerRequest(
          recordingContext(ctx, recording, steps, source?.model),
          request,
          recording.earlier,
        );
        if (reply && !request.signal.aborted) {
          replied = true;
          const done = steps.finished();
          const listed = done.length > 0 ? { ...reply, steps: done } : reply;
          await request.reply(listed);
          recording.reply(listed);
        }
      } finally {
        await recording.end(request.signal.aborted);
      }
    },
  });
}

export const app = createAssistantApp();

export default app;
