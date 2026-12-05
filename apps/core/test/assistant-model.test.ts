import type { AppDefinition, AssistantRequestCall } from "@meetsanctum/app-sdk";
import assistant from "@meetsanctum/assistant";
import { expect, it, vi } from "vitest";

import { chatOn } from "./ask-support.js";
import { command, lampsCore, radio, settled } from "./devices-support.js";
import {
  fakeSources,
  officeMac,
  type FakeAnswer,
  type FakeSources,
} from "./models-support.js";
import { deferredDelivery, deferredResult, post } from "./support.js";

// Sanctum's Assistant with the home's AI model: what none of its sentences
// cover goes to the model, whose tool calls change the home through the
// core, and whose last words are the reply.

/** The model's answers, one per question, the last one from then on. */
function answering(
  sources: FakeSources,
  answers: (FakeAnswer | (() => FakeAnswer))[],
) {
  let asked = 0;
  Object.defineProperty(sources.ollama, "answer", {
    get: () => {
      const answer = answers[Math.min(asked++, answers.length - 1)]!;
      return typeof answer === "function" ? answer() : answer;
    },
    configurable: true,
  });
}

async function household(app: AppDefinition = assistant) {
  const sources = fakeSources();
  const { core, maya, lamp } = await lampsCore({
    apps: [{ app, origin: "official" }],
    modelFetchers: sources.fetchers,
  });
  const office = (
    await post(core, "/api/places/rooms/add", { name: "Office" }, maya)
  ).json().id as string;
  await post(core, "/api/devices/update", { id: lamp, roomId: office }, maya);
  const ask = chatOn(core, maya.token);
  return { core, maya, lamp, office, sources, ask };
}

async function withModel(app?: AppDefinition) {
  const home = await household(app);
  const added = await post(
    home.core,
    "/api/models/sources",
    {
      kind: "computer",
      address: officeMac,
      computer: "Office Mac",
      model: "qwen3:8b",
    },
    home.maya,
  );
  expect(added.statusCode).toBe(200);
  await vi.waitFor(() =>
    expect(home.core.models.info().sources[0]?.check).toBeDefined(),
  );
  home.sources.chats.length = 0;
  return home;
}

async function addProvider({
  core,
  maya,
  sources,
}: Awaited<ReturnType<typeof household>>) {
  const added = await post(
    core,
    "/api/models/sources",
    {
      kind: "openrouter",
      key: sources.openRouter.key,
      model: "openai/gpt-5-mini",
    },
    maya,
  );
  expect(added.statusCode).toBe(200);
  const { addedSourceId } = added.json<{ addedSourceId: string }>();
  await vi.waitFor(() =>
    expect(
      core.models.info().sources.find(({ id }) => id === addedSourceId)?.check,
    ).toBeDefined(),
  );
  return addedSourceId;
}

it("returns the selected model and its outage time through the Assistant action", async () => {
  const { core, maya, sources } = await household();
  const status = async () => {
    const response = await post(
      core,
      "/api/apps/sanctum.assistant/actions/assistant.model",
      {},
      maya,
    );
    expect(response.statusCode).toBe(200);
    return response.json();
  };
  expect(await status()).toEqual({ source: null });

  const added = await post(
    core,
    "/api/models/sources",
    {
      kind: "computer",
      address: officeMac,
      computer: "Office Mac",
      model: "qwen3:8b",
    },
    maya,
  );
  expect(added.statusCode).toBe(200);
  const { addedSourceId } = added.json();
  await vi.waitFor(() =>
    expect(core.models.info().sources[0]?.checking).toBeUndefined(),
  );
  sources.ollama.up = false;
  const checked = await post(
    core,
    `/api/models/sources/${addedSourceId}/check`,
    {},
    maya,
  );
  expect(checked.statusCode).toBe(200);
  await vi.waitFor(async () =>
    expect(await status()).toEqual({
      source: {
        name: "Office Mac",
        model: "Qwen3 8B",
        inHome: true,
        downSince: core.now().toISOString(),
      },
    }),
  );
});

it("changes the lights the model asks for, and confirms when it says Done", async () => {
  const { ask, office, sources } = await withModel();
  answering(sources, [
    {
      text: [],
      callsTool: true,
      toolName: "lights",
      toolArguments: JSON.stringify({
        place: { kind: "room", id: office },
        to: "on",
      }),
    },
    { text: ["Done."] },
  ]);

  const asked = await ask("Make it cosy in the Office");

  expect(asked.statusCode).toBe(200);
  expect(asked.reply).toEqual("Done.");
  expect(
    asked.events.filter(
      ({ kind }) => kind === "asking" || kind === "acting" || kind === "reply",
    ),
  ).toEqual([
    { kind: "asking", model: "Qwen3 8B" },
    { kind: "acting" },
    expect.objectContaining({ kind: "reply" }),
  ]);
  expect(radio.gadgets.get("lamp-1")?.state).toMatchObject({ on: true });
  expect(sources.chats).toHaveLength(2);
  // The second question carries the lights tool's answer.
  const messages = sources.chats[1]!.messages as {
    role: string;
    content: string;
  }[];
  const result = messages.filter(({ role }) => role === "tool").at(-1);
  expect(JSON.parse(result!.content)).toMatchObject({
    lights: [
      expect.objectContaining({
        result: expect.stringMatching(/^(sent|confirmed)$/),
      }),
    ],
  });
});

it("puts a light back using the state recorded in the same conversation", async () => {
  const { ask, core, maya, lamp, office, sources } = await withModel();
  expect(
    (
      await command(core, maya.token, lamp, "light", {
        on: true,
        brightness: 67,
      })
    ).statusCode,
  ).toBe(200);
  await settled();
  answering(sources, [
    {
      text: [],
      callsTool: true,
      toolName: "lights",
      toolArguments: JSON.stringify({
        place: { kind: "room", id: office },
        set: { brightness: 20 },
      }),
    },
    { text: ["Done."] },
    () => {
      const messages = sources.chats.at(-1)!.messages as {
        role: string;
        content: string;
      }[];
      expect(messages.at(-1)?.content).toBe("Put it back");
      // The earlier exchange's lights answer, after the Assistant's own
      // lookups.
      const result = messages.find(
        ({ role, content }) => role === "tool" && content.includes('"lights"'),
      )!;
      const {
        lights: [{ device, capability, before }],
      } = JSON.parse(result.content);
      return {
        text: [],
        callsTool: true,
        toolName: "device_command",
        toolArguments: JSON.stringify({
          device,
          capability,
          command: { on: before.on, brightness: before.brightness },
        }),
      };
    },
    { text: ["Done."] },
  ]);

  expect((await ask("Give the Office a dim glow")).reply).toBe("Done.");
  expect(radio.gadgets.get("lamp-1")?.state).toMatchObject({ brightness: 20 });
  expect((await ask("Put it back")).reply).toBe("Done.");
  expect(radio.gadgets.get("lamp-1")?.state).toMatchObject({
    on: true,
    brightness: 67,
  });
});

it("gives a newly chosen model none of what the one before heard", async () => {
  const home = await withModel();
  const { ask, core, maya, sources } = home;
  answering(sources, [{ text: ["It's cosy now."] }]);
  expect((await ask("Make it cosy in the Office")).reply).toEqual(
    "It's cosy now.",
  );

  const provider = await addProvider(home);
  await post(core, `/api/models/sources/${provider}/use`, {}, maya);
  sources.chats.length = 0;
  sources.openRouter.answer = { text: ["Here's one."] };

  expect((await ask("Tell me a joke")).reply).toEqual("Here's one.");
  const asked = JSON.stringify(sources.chats);
  expect(asked).toContain("Tell me a joke");
  expect(asked).not.toContain("Make it cosy");
  expect(asked).not.toContain("It's cosy now.");
});

it("ends a follow-up holding earlier exchanges when the model changes before its first answer", async () => {
  const entered = deferredResult<AssistantRequestCall>();
  const resume = deferredDelivery();
  const finished = deferredDelivery();
  const followUp = "Tell me a joke";
  const home = await withModel({
    ...assistant,
    async requests(ctx, request) {
      if (request.text !== followUp) return assistant.requests!(ctx, request);
      entered.resolve(request);
      try {
        await resume.promise;
        await assistant.requests!(ctx, request);
      } finally {
        finished.resolve();
      }
    },
  });
  const { ask, core, maya, sources } = home;
  const provider = await addProvider(home);
  answering(sources, [{ text: ["It's cosy now."] }]);
  expect((await ask("Make it cosy in the Office")).reply).toEqual(
    "It's cosy now.",
  );
  sources.chats.length = 0;

  const pending = ask(followUp);
  try {
    const request = await entered.promise;
    expect(request.earlier).toMatchObject([
      { asked: "Make it cosy in the Office", reply: "It's cosy now." },
    ]);
    expect(
      (await post(core, `/api/models/sources/${provider}/use`, {}, maya))
        .statusCode,
    ).toBe(200);
    await vi.waitFor(() => expect(request.signal.aborted).toBe(true));
    resume.resolve();
    expect((await pending).reply).toEqual(null);
    await finished.promise;
    expect(sources.chats).toEqual([]);
  } finally {
    resume.resolve();
  }
});

it.each(["change", "remove"] as const)(
  "keeps the active model's history when the household uses %s on a saved source",
  async (operation) => {
    const home = await withModel();
    const { ask, core, maya, sources } = home;
    const provider = await addProvider(home);
    answering(sources, [{ text: ["It's cosy now."] }]);
    await ask("Make it cosy in the Office");
    const by = { clientId: maya.client.id };
    if (operation === "change") {
      await core.models.change(
        provider,
        { model: "anthropic/claude-haiku-4.5" },
        by,
      );
      await vi.waitFor(() =>
        expect(
          core.models.info().sources.find(({ id }) => id === provider)
            ?.checking,
        ).toBeUndefined(),
      );
    } else {
      core.models.remove(provider, by);
    }
    sources.chats.length = 0;
    await ask("Tell me a joke");

    expect(sources.chats).toHaveLength(1);
    expect(JSON.stringify(sources.chats[0]?.messages)).toContain(
      "It's cosy now.",
    );
  },
);

it("checks that Ollama still runs the selected model locally before asking it", async () => {
  const { ask, core, sources } = await withModel();
  const [source] = core.models.info().sources;
  expect(source?.remote).toBe(false);
  sources.ollama.models[0]!.remote_host = "https://ollama.com";

  expect((await ask("Make it cosy in the Office")).reply).toEqual(
    "The AI model isn't answering. Simple commands still work.",
  );
  expect(sources.chats).toEqual([]);
  expect(core.models.info().sources[0]?.remote).toBe(true);
});

it("says a model is needed when the household chose none", async () => {
  const { ask, sources } = await household();
  const asked = await ask("Make it cosy in the Office");
  expect(asked.reply).toEqual(
    "That needs an AI model. You can choose one in Settings, AI Models.",
  );
  expect(sources.chats).toEqual([]);
});
