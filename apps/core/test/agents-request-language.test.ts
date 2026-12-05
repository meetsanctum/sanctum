import {
  aiAssistantPermission,
  assistantAppId,
  controlPermission,
  defineAction,
  defineApp,
  permissionWords,
  readPermission,
  type AiToolAnswer,
  type AssistantRequestCall,
  type RequestContext,
} from "@meetsanctum/app-sdk";
import { expect, it } from "vitest";
import { z } from "zod";

import { base, useCleanUps } from "./app-apart-support.js";
import { askAssistant } from "./ask-support.js";
import { lampsCore, radio } from "./devices-support.js";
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

const example = defineApp({
  ...base,
  id: "sanctum.example",
  name: { en: "Example", de: "Beispiel" },
  permissions: [],
  actions: [
    defineAction({
      id: "example.sweep",
      title: { en: "Sweep", de: "Kehren" },
      tier: "write",
      input: z.object({}),
      output: z.object({}),
      assistant: { starts: "off", description: "Sweep the floors." },
      run: async () => ({}),
    }),
  ],
});

async function household(version = "0.11.3") {
  const script: { current: Script } = { current: async () => {} };
  const assistant = defineApp({
    ...base,
    id: assistantAppId,
    name: "Assistant",
    version,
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
    apps: [
      { app: assistant, origin: "official" },
      { app: example, origin: "official" },
    ],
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
  await radio.add("sensor-1", "sensor", "Climate sensor");
  const sensor = core.devices
    .list()
    .find(({ driverName }) => driverName === "Climate sensor")!;
  const on = await post(
    core,
    "/api/agents/can-use/area",
    { id: readPermission("sensor"), on: true },
    maya,
  );
  expect(on.statusCode).toBe(200);

  const seen: {
    language: string;
    overview: AiToolAnswer;
    lights: AiToolAnswer;
    command: AiToolAnswer;
    sweep: AiToolAnswer;
  }[] = [];
  script.current = async (ctx, request) => {
    seen.push({
      language: request.language,
      overview: await ctx.ai.call("home_overview", {}),
      lights: await ctx.ai.call("lights", {
        place: { kind: "home" },
        to: "on",
      }),
      command: await ctx.ai.call("device_command", {
        device: sensor.id,
        capability: "temperature",
        command: {},
      }),
      sweep: await ctx.ai.call("sanctum_example_sweep", {}),
    });
    await request.reply({ text: "Fertig." });
  };
  await askAssistant(core, maya.token, { text: "Mach das Licht an" });

  const de = pagesIn("de");
  const lightControl = permissionWords("de", controlPermission("light")).title;
  expect(seen).toHaveLength(1);
  const [{ language, overview, lights, command, sweep }] = seen as [
    (typeof seen)[number],
  ];
  expect(language).toBe("de");
  const shown = JSON.parse(overview.text) as {
    notAllowed: { title: string; where: string }[];
    notForAgents: { where: string }[];
  };
  expect(shown.notAllowed).toContainEqual(
    expect.objectContaining({ title: lightControl, where: de.canUse }),
  );
  expect(shown.notAllowed).toContainEqual({
    title: "Kehren",
    where: "Einstellungen für Beispiel",
  });
  expect(shown.notForAgents.map(({ where }) => where)).toContain(de.devices);
  expect(lights).toMatchObject({
    isError: true,
    refusal: { code: "areas_off", areas: [controlPermission("light")] },
    text: `“${lightControl}” is switched off for AI agents in ${de.canUse}.`,
  });
  expect(command).toMatchObject({
    isError: true,
    refusal: { code: "device_not_for_agents", device: sensor.id },
    text: `Changing “${sensor.name}” isn't for AI agents: a person does that in ${de.devices}.`,
  });
  expect(sweep).toMatchObject({
    isError: true,
    refusal: {
      code: "offer_off",
      app: "sanctum.example",
      item: "example.sweep",
    },
    text: "“Kehren” is switched off for AI agents in Einstellungen für Beispiel.",
  });
});

it("keeps overview labels in the home's language for older Assistant versions", async () => {
  const { core, maya, script } = await household("0.11.2");
  core.people.update(maya.person.id, { language: "de" });
  const area = controlPermission("light");
  const off = await post(
    core,
    "/api/agents/can-use/area",
    { id: area, on: false },
    maya,
  );
  expect(off.statusCode).toBe(200);

  const seen: AiToolAnswer[] = [];
  script.current = async (ctx, request) => {
    expect(request.language).toBe("de");
    seen.push(await ctx.ai.call("home_overview", {}));
    await request.reply({ text: "Fertig." });
  };
  await askAssistant(core, maya.token, { text: "Mach das Licht aus" });

  expect(seen).toHaveLength(1);
  expect(JSON.parse(seen[0]!.text).notAllowed).toContainEqual({
    area,
    title: permissionWords("en", area).title,
    where: pagesIn("en").canUse,
  });
});
