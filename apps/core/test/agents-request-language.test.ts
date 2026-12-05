import {
  aiAssistantPermission,
  assistantAppId,
  controlPermission,
  defineApp,
  permissionWords,
  type AiToolAnswer,
  type AssistantRequestCall,
  type RequestContext,
} from "@meetsanctum/app-sdk";
import { expect, it } from "vitest";

import { base, useCleanUps } from "./app-apart-support.js";
import { askAssistant } from "./ask-support.js";
import { lampsCore } from "./devices-support.js";
import { pagesIn } from "../src/agents/page-words.js";
import { post } from "./support.js";

// An assistant's tools name switches and pages in the language of the
// request it acts on, as the person sees them in Settings, so a German reply
// can pass them on, here in a home whose language is English. Their
// sentences stay in English, as every tool's do.

useCleanUps();

type Script = (
  ctx: RequestContext,
  request: AssistantRequestCall,
) => Promise<void>;

async function household() {
  const script: { current: Script } = { current: async () => {} };
  const assistant = defineApp({
    ...base,
    id: assistantAppId,
    name: "Assistant",
    permissions: [
      {
        id: aiAssistantPermission,
        reason: "To do what you ask.",
        needed: true,
      },
    ],
    actions: [],
    requests: (ctx, request) => script.current(ctx, request),
  });
  const home = await lampsCore({
    apps: [{ app: assistant, origin: "official" }],
  });
  return { ...home, script };
}

it("names what's switched off, and where, in the request's language", async () => {
  const { core, maya, script } = await household();
  core.people.update(maya.person.id, { language: "de" });
  const off = await post(
    core,
    "/api/agents/can-use/area",
    { id: controlPermission("light"), on: false },
    maya,
  );
  expect(off.statusCode).toBe(200);

  const seen: {
    language: string;
    overview: AiToolAnswer;
    lights: AiToolAnswer;
  }[] = [];
  script.current = async (ctx, request) => {
    seen.push({
      language: request.language,
      overview: await ctx.ai.call("home_overview", {}),
      lights: await ctx.ai.call("lights", {
        place: { kind: "home" },
        to: "on",
      }),
    });
    await request.reply({ text: "Fertig." });
  };
  await askAssistant(core, maya.token, { text: "Mach das Licht an" });

  const de = pagesIn("de");
  const lightControl = permissionWords("de", controlPermission("light")).title;
  expect(seen).toHaveLength(1);
  const [{ language, overview, lights }] = seen as [(typeof seen)[number]];
  expect(language).toBe("de");
  const shown = JSON.parse(overview.text) as {
    notAllowed: { title: string; where: string }[];
    notForAgents: { where: string }[];
  };
  expect(shown.notAllowed).toContainEqual(
    expect.objectContaining({ title: lightControl, where: de.canUse }),
  );
  expect(shown.notForAgents.map(({ where }) => where)).toContain(de.devices);
  expect(lights).toMatchObject({
    isError: true,
    refusal: { code: "areas_off", areas: [controlPermission("light")] },
    text: `“${lightControl}” is switched off for AI agents in ${de.canUse}.`,
  });
});
