import { createAssistantApp } from "@meetsanctum/assistant";
import { expect, it, vi } from "vitest";

import { askAssistant, chatOn } from "./ask-support.js";
import { assistantPackage } from "./assistant-package.js";
import { lampsCore } from "./devices-support.js";
import { fakeSources, officeMac } from "./models-support.js";
import { deferredDelivery, get, post } from "./support.js";

// The household's conversations, which the Assistant keeps in its own
// database: the core relays a screen's reading, archiving and deleting of
// them, and a model online gets only what was answered online.

async function household() {
  const sources = fakeSources();
  const { core, maya } = await lampsCore({
    apps: [assistantPackage(createAssistantApp())],
    modelFetchers: sources.fetchers,
  });
  return { core, maya, sources };
}

type Listed = {
  threads: { id: string; title: string; archived: boolean; running: boolean }[];
  archivedCount: number;
  next: string | null;
};

it("lists, reads, archives and deletes the household's conversations", async () => {
  const { core, maya } = await household();
  const first = chatOn(core, maya.token);
  const asked = await first("Hello");
  await first("And again");
  const other = await chatOn(core, maya.token)("Something else");
  const list = async (archived = false) => {
    const listed = await get(
      core,
      `/api/assistant/threads${archived ? "?archived=true" : ""}`,
      maya,
    );
    expect(listed.statusCode).toBe(200);
    return listed.json<Listed>();
  };

  expect(await list()).toEqual({
    threads: [
      expect.objectContaining({
        id: other.thread,
        title: "Something else",
        archived: false,
        running: false,
      }),
      expect.objectContaining({
        id: asked.thread,
        title: "Hello",
        archived: false,
        running: false,
      }),
    ],
    archivedCount: 0,
    next: null,
  });
  const read = await get(core, `/api/assistant/threads/${asked.thread}`, maya);
  expect(read.statusCode).toBe(200);
  expect(read.json()).toMatchObject({
    thread: { id: asked.thread, running: false },
    exchanges: [
      { asked: "Hello", how: "typed", answeredIn: "local" },
      { asked: "And again", how: "typed", answeredIn: "local" },
    ],
    before: null,
  });

  const archived = await post(
    core,
    "/api/assistant/threads/archive",
    { thread: asked.thread, archived: true },
    maya,
  );
  expect(archived.statusCode).toBe(200);
  expect((await list()).threads.map(({ id }) => id)).toEqual([other.thread]);
  expect((await list(true)).threads.map(({ id }) => id)).toEqual([
    asked.thread,
  ]);

  const deleted = await post(
    core,
    "/api/assistant/threads/delete",
    { thread: asked.thread },
    maya,
  );
  expect(deleted.statusCode).toBe(200);
  expect(
    (await get(core, `/api/assistant/threads/${asked.thread}`, maya))
      .statusCode,
  ).toBe(404);

  const all = await post(core, "/api/assistant/threads/delete-all", {}, maya);
  expect(all.statusCode).toBe(200);
  expect(all.json()).toEqual({ deleted: 1 });
  expect((await list()).threads).toEqual([]);
});

it("relays conversations only to someone signed in on a screen", async () => {
  const { core } = await household();

  expect((await get(core, "/api/assistant/threads")).statusCode).toBe(401);
  expect(
    (await post(core, "/api/assistant/threads/delete-all", {})).statusCode,
  ).toBe(401);
});

it("gives a model online only what was answered online, and one in the home all of it", async () => {
  const { core, maya, sources } = await household();
  const use = (id: string) =>
    post(core, `/api/models/sources/${id}/use`, {}, maya);
  const added = async (body: Record<string, unknown>) => {
    const response = await post(core, "/api/models/sources", body, maya);
    expect(response.statusCode).toBe(200);
    const { addedSourceId } = response.json<{ addedSourceId: string }>();
    await vi.waitFor(() =>
      expect(
        core.models.info().sources.find(({ id }) => id === addedSourceId)
          ?.check,
      ).toBeDefined(),
    );
    return addedSourceId;
  };
  const local = await added({
    kind: "computer",
    address: officeMac,
    computer: "Office Mac",
    model: "qwen3:8b",
  });
  const online = await added({
    kind: "openrouter",
    key: sources.openRouter.key,
    model: "openai/gpt-5-mini",
  });
  const ask = chatOn(core, maya.token);

  await use(local);
  sources.ollama.answer = { text: ["It's cosy now."] };
  await ask("Make it cosy in the Office");

  await use(online);
  sources.chats.length = 0;
  sources.openRouter.answer = { text: ["Here's one."] };
  const joke = await ask("Tell me a joke");
  expect(joke.reply).toBe("Here's one.");
  const toOnline = JSON.stringify(sources.chats);
  expect(toOnline).toContain("Tell me a joke");
  expect(toOnline).not.toContain("Make it cosy");

  await use(local);
  sources.chats.length = 0;
  sources.ollama.answer = { text: ["Another."] };
  await ask("And another");
  const toLocal = JSON.stringify(sources.chats);
  expect(toLocal).toContain("Make it cosy");
  expect(toLocal).toContain("Here's one.");

  const read = await get(core, `/api/assistant/threads/${joke.thread}`, maya);
  expect(
    read
      .json<{ exchanges: { answeredIn: string }[] }>()
      .exchanges.map(({ answeredIn }) => answeredIn),
  ).toEqual(["local", "cloud", "local"]);
});

it("asks the model a conversation chose, keeps it with the thread, and refuses one the home hasn't", async () => {
  const { core, maya, sources } = await household();
  const added = async (body: Record<string, unknown>) => {
    const response = await post(core, "/api/models/sources", body, maya);
    const { addedSourceId } = response.json<{ addedSourceId: string }>();
    await vi.waitFor(() =>
      expect(
        core.models.info().sources.find(({ id }) => id === addedSourceId)
          ?.check,
      ).toBeDefined(),
    );
    return addedSourceId;
  };
  // The household's model is the one in the home, added first.
  await added({
    kind: "computer",
    address: officeMac,
    computer: "Office Mac",
    model: "qwen3:8b",
  });
  const online = await added({
    kind: "openrouter",
    key: sources.openRouter.key,
    model: "openai/gpt-5-mini",
  });
  sources.ollama.answer = { text: ["It's cosy now."] };
  const first = await askAssistant(core, maya.token, {
    text: "Make it cosy in the Office",
  });
  expect(first.reply).toBe("It's cosy now.");

  sources.chats.length = 0;
  sources.openRouter.answer = { text: ["Here's one."] };
  const joke = await askAssistant(core, maya.token, {
    text: "Tell me a joke",
    thread: first.thread,
    source: online,
  });
  expect(joke.reply).toBe("Here's one.");
  // The request names the model it asks, not the household's.
  const chosenName = core.models
    .info()
    .sources.find(({ id }) => id === online)!.modelName;
  expect(joke.events).toContainEqual({ kind: "asking", model: chosenName });
  // Earlier messages stay local.
  const toOnline = JSON.stringify(sources.chats);
  expect(toOnline).toContain("Tell me a joke");
  expect(toOnline).not.toContain("Make it cosy");
  expect(core.models.inUse()?.shown.name).toBe("Office Mac");

  const read = await get(core, `/api/assistant/threads/${first.thread}`, maya);
  expect(read.json()).toMatchObject({
    thread: { source: online },
    exchanges: [{ answeredIn: "local" }, { answeredIn: "cloud" }],
  });

  const refused = await post(
    core,
    "/api/assistant/ask",
    { text: "Hi", source: "8a3c1c51-2f0b-4c38-9a8e-6d5f4e3b2a1c" },
    maya,
  );
  expect(refused.statusCode).toBe(404);
});

it("includes the active request when a conversation is reopened", async () => {
  const entered = deferredDelivery();
  const release = deferredDelivery();
  const app = createAssistantApp();
  const { core, maya } = await lampsCore({
    apps: [
      assistantPackage({
        ...app,
        requests: (ctx, request) =>
          app.requests!(ctx, {
            ...request,
            async reply(answer) {
              entered.resolve();
              await release.promise;
              await request.reply(answer);
            },
          }),
      }),
    ],
  });
  try {
    const response = await post(
      core,
      "/api/assistant/ask",
      { text: "Hello" },
      maya,
    );
    expect(response.statusCode).toBe(200);
    const started = response.json<{ request: string; thread: string }>();
    await entered.promise;
    const read = await get(
      core,
      `/api/assistant/threads/${started.thread}`,
      maya,
    );
    expect(read.json()).toMatchObject({
      request: started.request,
      thread: { running: true },
      exchanges: [{ asked: "Hello", reply: null }],
    });
    const stopped = await post(
      core,
      "/api/assistant/stop",
      { request: started.request },
      maya,
    );
    expect(stopped.json()).toEqual({ stopped: true });
    const after = await get(
      core,
      `/api/assistant/threads/${started.thread}`,
      maya,
    );
    expect(after.json()).toMatchObject({
      request: null,
      thread: { running: false },
    });
  } finally {
    release.resolve();
  }
});
