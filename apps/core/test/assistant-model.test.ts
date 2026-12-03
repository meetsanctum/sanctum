import assistant from "@meetsanctum/assistant";
import { expect, it, vi } from "vitest";

import { lampsCore, radio } from "./devices-support.js";
import {
  fakeSources,
  officeMac,
  type FakeAnswer,
  type FakeSources,
} from "./models-support.js";
import { post } from "./support.js";

// Sanctum's Assistant with the home's AI model: what none of its sentences
// cover goes to the model, whose tool calls change the home through the
// core, and whose last words are the reply.

/** The model's answers, one per question, the last one from then on. */
function answering(sources: FakeSources, answers: FakeAnswer[]) {
  let asked = 0;
  Object.defineProperty(sources.ollama, "answer", {
    get: () => answers[Math.min(asked++, answers.length - 1)],
    configurable: true,
  });
}

async function household() {
  const sources = fakeSources();
  const { core, maya, lamp } = await lampsCore({
    apps: [{ app: assistant, origin: "official" }],
    modelFetchers: sources.fetchers,
  });
  const office = (
    await post(core, "/api/places/rooms/add", { name: "Office" }, maya)
  ).json().id as string;
  await post(core, "/api/devices/update", { id: lamp, roomId: office }, maya);
  const ask = (text: string) =>
    post(core, "/api/assistant/ask", { text }, maya);
  return { core, maya, office, sources, ask };
}

async function withModel() {
  const home = await household();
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
  expect(asked.json()).toEqual({ reply: "Done." });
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

it("gives a newly chosen model none of what the one before heard", async () => {
  const { ask, core, maya, sources } = await withModel();
  answering(sources, [{ text: ["It's cosy now."] }]);
  expect((await ask("Make it cosy in the Office")).json()).toEqual({
    reply: "It's cosy now.",
  });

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
  const { addedSourceId } = added.json();
  await vi.waitFor(() =>
    expect(
      core.models.info().sources.find(({ id }) => id === addedSourceId)?.check,
    ).toBeDefined(),
  );
  await post(core, `/api/models/sources/${addedSourceId}/use`, {}, maya);
  sources.chats.length = 0;
  sources.openRouter.answer = { text: ["Here's one."] };

  expect((await ask("Tell me a joke")).json()).toEqual({
    reply: "Here's one.",
  });
  const asked = JSON.stringify(sources.chats);
  expect(asked).toContain("Tell me a joke");
  expect(asked).not.toContain("Make it cosy");
  expect(asked).not.toContain("It's cosy now.");
});

it("says a model is needed when the household chose none", async () => {
  const { ask, sources } = await household();
  const asked = await ask("Make it cosy in the Office");
  expect(asked.json()).toEqual({
    reply: "That needs an AI model. You can choose one in Settings, AI Models.",
  });
  expect(sources.chats).toEqual([]);
});
