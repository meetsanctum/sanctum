import {
  activityReadPermission,
  modelsUsePermission,
} from "@meetsanctum/app-sdk";
import assistant from "@meetsanctum/assistant";
import { expect, it, vi } from "vitest";

import { lampsCore, radio } from "./devices-support.js";
import { fakeSources, officeMac } from "./models-support.js";
import { post } from "./support.js";

async function household() {
  const sources = fakeSources();
  const { core, maya, lamp } = await lampsCore({
    apps: [{ app: assistant, origin: "official" }],
    modelFetchers: sources.fetchers,
  });
  const { token } = maya;
  const office = (
    await post(core, "/api/places/rooms/add", { name: "Office" }, { token })
  ).json().id as string;
  await post(core, "/api/devices/update", { id: lamp, roomId: office }, maya);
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
  await vi.waitFor(() =>
    expect(core.models.info().sources[0]?.check).toBeDefined(),
  );
  sources.chats.length = 0;
  const ask = (text: string) =>
    post(core, "/api/assistant/ask", { text }, maya);
  return { core, maya, office, sources, ask };
}

it("sends a confirmed light change, gives the model its outcome, and returns its reply", async () => {
  const { ask, office, sources } = await household();
  const before = radio.received.length;
  sources.ollama.answer = {
    text: [],
    callsTool: true,
    toolName: "lights",
    toolArguments: JSON.stringify({
      place: { kind: "room", id: office },
      to: "on",
    }),
  };
  const proposal = await ask("Make it cosy in the Office");
  expect(proposal.statusCode).toBe(200);
  expect(proposal.json()).toEqual({
    reply: "Should I turn on the lights in “Office”? Say or type “Confirm”.",
  });
  expect(radio.received).toHaveLength(before);

  sources.ollama.answer = { text: ["I turned on the Office lights."] };
  const confirmed = await ask("Confirm");
  expect(confirmed.statusCode).toBe(200);
  expect(confirmed.json()).toEqual({ reply: "I turned on the Office lights." });
  expect(radio.gadgets.get("lamp-1")?.state).toMatchObject({ on: true });
  expect(sources.chats).toHaveLength(2);
  const messages = sources.chats[1]?.messages as {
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
  expect((await ask("Confirm")).json()).toEqual({ reply: "Nothing changed." });
});

it("keeps known lighting commands available when the model permission is revoked", async () => {
  const { core, maya, ask, sources } = await household();
  const revoked = await post(
    core,
    `/api/apps/${assistant.id}/permissions/update`,
    { permission: modelsUsePermission, granted: false },
    maya,
  );
  expect(revoked.statusCode).toBe(200);
  const known = await ask("Turn on the Office lights");
  expect(known.statusCode).toBe(200);
  expect(known.json()).toEqual({ reply: "Office lights are on." });
  expect(radio.gadgets.get("lamp-1")?.state).toMatchObject({ on: true });
  const unknown = await ask("What's the weather tomorrow?");
  expect(unknown.statusCode).toBe(200);
  expect(unknown.json()).toEqual({
    reply:
      "AI model access is off for the Assistant. Simple commands still work.",
  });
  expect(sources.chats).toEqual([]);
});

it("ends an active Assistant request and clears history when an AI area is revoked", async () => {
  const { core, maya, ask, sources } = await household();
  const setArea = (on: boolean) =>
    post(
      core,
      "/api/agents/can-use/area",
      { id: activityReadPermission, on },
      maya,
    );
  expect((await setArea(true)).statusCode).toBe(200);
  sources.ollama.answer = { text: ["Earlier activity summary."] };
  expect((await ask("What took place earlier?")).statusCode).toBe(200);
  sources.ollama.answer = { hangs: true };
  const pending = ask("Tell me more about that");
  await vi.waitFor(() => expect(sources.chats).toHaveLength(2));
  expect((await setArea(false)).statusCode).toBe(200);
  expect((await pending).statusCode).toBe(503);
  await vi.waitFor(() => expect(sources.stopped).toBe(1));

  sources.ollama.answer = { text: ["What would you like to know?"] };
  expect((await ask("What about this morning?")).statusCode).toBe(200);
  expect(JSON.stringify(sources.chats.at(-1))).not.toContain(
    "Earlier activity summary",
  );
});

it("clears conversations when the household changes from a local model to a provider", async () => {
  const { core, maya, ask, sources } = await household();
  sources.ollama.answer = { text: ["This reply stays with the local model."] };
  expect((await ask("Please answer this local question")).statusCode).toBe(200);
  const added = await post(
    core,
    "/api/models/sources",
    {
      kind: "openrouter",
      model: "openai/gpt-5-mini",
      key: sources.openRouter.key,
    },
    maya,
  );
  expect(added.statusCode).toBe(200);
  const id = added.json().addedSourceId as string;
  await vi.waitFor(() => {
    expect(
      core.models.info().sources.find((source) => source.id === id)?.check,
    ).toBeDefined();
  });
  const before = sources.chats.length;
  sources.ollama.answer = { hangs: true };
  const pending = ask("Tell me more about the local question");
  await vi.waitFor(() => expect(sources.chats).toHaveLength(before + 1));
  expect(
    (await post(core, `/api/models/sources/${id}/use`, {}, maya)).statusCode,
  ).toBe(200);
  expect((await pending).statusCode).toBe(503);
  sources.openRouter.answer = { text: ["A new conversation."] };
  expect((await ask("What did we discuss?")).json()).toEqual({
    reply: "A new conversation.",
  });
  expect(JSON.stringify(sources.chats.at(-1))).not.toContain("local question");
  expect(JSON.stringify(sources.chats.at(-1))).not.toContain(
    "stays with the local model",
  );
});
