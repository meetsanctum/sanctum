import {
  aiAssistantPermission,
  assistantAppId,
  defineAction,
  defineApp,
  modelSourceShownSchema,
  modelsUsePermission,
  placesReadPermission,
  readPermission,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import { answerRequest } from "./requests.js";
import { notUnderstood, sentences } from "./sentences.js";
import { inEachLanguage } from "./words.js";

// Sanctum's Assistant: the household's one assistant, which answers what
// someone says to a smart speaker or types to Sanctum. It knows its own
// sentences, in English and German, and does what they ask through the
// tools every AI agent gets: lights on, off, brighter, dimmer, to a
// brightness, a white or a colour, for the speaker's room, a room, a floor,
// a light or the whole home; a room's mood by its name; and putting back a
// direct light change when no mood has run since. Anything else goes to the
// home's AI model, when the household chose one. Its page is in ./ui.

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

export const app = defineApp({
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
  version: "0.11.5",
  core: "^2.1.0",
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
  actions: [model],
  events: [],
  sentences,
  notUnderstood,
  async requests(ctx, request) {
    const reply = await answerRequest(ctx, request);
    if (reply && !request.signal.aborted) await request.reply(reply);
  },
});

export default app;
