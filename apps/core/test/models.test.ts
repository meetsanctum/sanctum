import {
  assistantAppId,
  type ModelSourceLook,
  type ModelsInfo,
} from "@meetsanctum/app-sdk";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

import { activity } from "../src/activity/schema.js";
import { maxResponseBytes } from "../src/models/client.js";
import { modelSources, modelTokens } from "../src/models/schema.js";
import { fakeSources, officeMac, type FakeSources } from "./models-support.js";
import {
  claimed,
  get,
  post,
  sharedClient,
  testCore,
  type TestCore,
} from "./support.js";

// The home's AI models: the household adds Ollama on a computer in the home
// or a provider with its key, one source is in use, and Settings checks each
// with a short question and one tool. Keys are sealed and never answered.

async function home(sources: FakeSources = fakeSources()) {
  const core = await testCore({ modelFetchers: sources.fetchers });
  const { token } = await claimed(core);
  return { core, token, sources };
}

const send = (
  core: TestCore,
  method: "PATCH" | "DELETE",
  url: string,
  token: string,
  payload?: unknown,
) =>
  core.server.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}` },
    ...(payload === undefined ? {} : { payload: payload as object }),
  });

// The sources once no check is under way.
async function checked(core: TestCore) {
  await vi.waitFor(() => {
    expect(core.models.info().sources.some((each) => each.checking)).toBe(
      false,
    );
  });
  return core.models.info();
}

const addOfficeMac = (core: TestCore, token: string, model = "qwen3:8b") =>
  post(
    core,
    "/api/models/sources",
    { kind: "computer", address: officeMac, computer: "Office Mac", model },
    { token },
  );

const addOpenRouter = (core: TestCore, token: string, sources: FakeSources) =>
  post(
    core,
    "/api/models/sources",
    {
      kind: "openrouter",
      key: sources.openRouter.key,
      model: "openai/gpt-5-mini",
    },
    { token },
  );

describe("AI models", () => {
  it("notifies other clients when a source is selected or cleared", async () => {
    const { core, token, sources } = await home();
    const display = sharedClient(core);
    const messages: unknown[] = [];
    core.auth.connections.add(core.auth.clients.authenticate(display.token)!, {
      close() {},
      send(raw) {
        const message = JSON.parse(String(raw));
        if (message.type === "models.source") messages.push(message);
      },
    });

    expect((await addOfficeMac(core, token)).statusCode).toBe(200);
    expect(messages).toEqual([{ type: "models.source" }]);
    const provider = await addOpenRouter(core, token, sources);
    expect(provider.statusCode).toBe(200);
    expect(messages).toHaveLength(1);

    const url = `/api/models/sources/${provider.json().addedSourceId}`;
    expect((await post(core, `${url}/use`, {}, { token })).statusCode).toBe(
      200,
    );
    expect((await send(core, "DELETE", url, token)).statusCode).toBe(200);
    expect(messages).toEqual(Array(3).fill({ type: "models.source" }));
  });

  it("finds Ollama on a computer in the home and lists its models", async () => {
    const { core, token, sources } = await home();
    sources.ollama.models.push(
      {
        name: "cloud-alias:latest",
        size: 300,
        remote_host: "https://ollama.com",
      },
      // Cloud models by name, whatever Ollama marks.
      { name: "gpt-oss:120b-cloud", size: 300 },
      { name: "gemma4:cloud", size: 300 },
    );
    const look = await post(
      core,
      "/api/models/look",
      { kind: "computer", address: officeMac },
      { token },
    );
    expect(look.statusCode).toBe(200);
    expect(look.json<ModelSourceLook>()).toEqual({
      found: true,
      address: "192.168.1.40:11434",
      models: [
        { id: "llama3.2:3b", name: "Llama3.2 3B", size: 2_000_000_000 },
        { id: "qwen3:8b", name: "Qwen3 8B", size: 5_200_000_000 },
      ],
    });
  });

  it("refuses an address outside the home's network", async () => {
    const { core, token, sources } = await home();
    for (const address of ["8.8.8.8", "127.0.0.1", "localhost:11434"]) {
      const look = await post(
        core,
        "/api/models/look",
        { kind: "computer", address },
        { token },
      );
      expect(look.json<ModelSourceLook>()).toMatchObject({ found: false });
    }
    const refused = await post(
      core,
      "/api/models/look",
      { kind: "computer", address: "8.8.8.8" },
      { token },
    );
    expect(refused.json()).toEqual({ found: false, problem: "refused" });
    expect(sources.requests).toEqual([]);
  });

  it("says when nothing answers at an address", async () => {
    const { core, token, sources } = await home();
    sources.ollama.up = false;
    const look = await post(
      core,
      "/api/models/look",
      { kind: "computer", address: `${officeMac}:11434` },
      { token },
    );
    expect(look.json()).toEqual({
      found: false,
      problem: "unreachable",
      address: "192.168.1.40:11434",
    });
  });

  it("reports an invalid answer when the computer has no Ollama model-list route", async () => {
    const sources = fakeSources();
    sources.fetchers.home = async () => new Response(null, { status: 404 });
    const { core, token } = await home(sources);
    const look = await post(
      core,
      "/api/models/look",
      { kind: "computer", address: officeMac },
      { token },
    );
    expect(look.json<ModelSourceLook>()).toMatchObject({
      found: false,
      problem: "answer",
    });
  });

  it("adds the first source in use and checks it with a tool", async () => {
    const { core, token, sources } = await home();
    const added = await addOfficeMac(core, token);
    expect(added.statusCode).toBe(200);
    expect(added.json<ModelsInfo>().sources).toMatchObject([
      {
        kind: "computer",
        model: "qwen3:8b",
        modelName: "Qwen3 8B",
        inUse: true,
      },
    ]);
    const [source] = (await checked(core)).sources;
    expect(source).toMatchObject({
      computer: "Office Mac",
      address: "192.168.1.40:11434",
      // The check says what it used, for Settings to show.
      check: { outcome: "answered", tokens: 46 },
      tokens: { today: 46, month: 46 },
    });
    expect(source!.check!.firstWordMs).toBeGreaterThanOrEqual(0);
    // The check asked as an app's turn would: one tool, streamed.
    expect(sources.chats[0]).toMatchObject({
      model: "qwen3:8b",
      stream: true,
      max_tokens: 1024,
      tools: [{ type: "function", function: { name: "get_time" } }],
    });
    const entry = core.db
      .select()
      .from(activity)
      .where(eq(activity.action, "models.add"))
      .get();
    expect(entry).toMatchObject({
      outcome: "ok",
      subjectId: source!.id,
      detail: { kind: "computer", model: "Qwen3 8B", computer: "Office Mac" },
    });
  });

  it("says when a model answers without using the tool", async () => {
    const sources = fakeSources();
    sources.ollama.answer = { callsTool: false };
    const { core, token } = await home(sources);
    await addOfficeMac(core, token, "llama3.2:3b");
    const [source] = (await checked(core)).sources;
    expect(source!.check).toMatchObject({ outcome: "noTool" });
  });

  it("refuses a model the computer doesn't have", async () => {
    const { core, token } = await home();
    const added = await addOfficeMac(core, token, "mistral:7b");
    expect(added.statusCode).toBe(404);
    expect(core.models.info().sources).toEqual([]);
  });

  it("keeps a provider's key sealed and never answers it", async () => {
    const { core, token, sources } = await home();
    const wrong = await post(
      core,
      "/api/models/look",
      { kind: "openrouter", key: "sk-or-v1-wrong-key" },
      { token },
    );
    expect(wrong.json()).toEqual({ found: false, problem: "key" });

    const look = await post(
      core,
      "/api/models/look",
      { kind: "openrouter", key: sources.openRouter.key },
      { token },
    );
    expect(look.json<ModelSourceLook>()).toMatchObject({
      found: true,
      models: [
        { id: "anthropic/claude-haiku-4.5" },
        { id: "openai/gpt-5-mini", name: "OpenAI: GPT-5 Mini" },
      ],
    });
    const added = await post(
      core,
      "/api/models/sources",
      {
        kind: "openrouter",
        key: sources.openRouter.key,
        model: "openai/gpt-5-mini",
      },
      { token },
    );
    expect(added.statusCode).toBe(200);
    expect(added.body).not.toContain(sources.openRouter.key);
    const [source] = (await checked(core)).sources;
    expect(source).toMatchObject({
      kind: "openrouter",
      modelName: "OpenAI: GPT-5 Mini",
      keyEnd: "4f2a",
      check: { outcome: "answered" },
    });
    const listed = await get(core, "/api/models", { token });
    expect(listed.body).not.toContain(sources.openRouter.key);
    const row = core.db.select().from(modelSources).get();
    expect(row!.sealedKey).not.toContain(sources.openRouter.key);
    // The key went only to OpenRouter.
    expect(
      sources.requests
        .filter((each) => each.authorization?.includes(sources.openRouter.key))
        .every((each) => each.url.startsWith("https://openrouter.ai/")),
    ).toBe(true);
  });

  it("uses one source at a time and none once it's removed", async () => {
    const { core, token, sources } = await home();
    await addOfficeMac(core, token);
    const addedRouter = await post(
      core,
      "/api/models/sources",
      {
        kind: "openrouter",
        key: sources.openRouter.key,
        model: "openai/gpt-5-mini",
      },
      { token },
    );
    let [mac, router] = (await checked(core)).sources;
    expect(addedRouter.json()).toMatchObject({
      addedSourceId: router!.id,
      sources: [{ id: mac!.id }, { id: router!.id }],
    });
    expect([mac!.inUse, router!.inUse]).toEqual([true, false]);

    await post(core, `/api/models/sources/${router!.id}/use`, {}, { token });
    [mac, router] = (await checked(core)).sources;
    expect([mac!.inUse, router!.inUse]).toEqual([false, true]);

    const removed = await send(
      core,
      "DELETE",
      `/api/models/sources/${router!.id}`,
      token,
    );
    expect(removed.json<ModelsInfo>().sources).toMatchObject([
      { id: mac!.id, inUse: false },
    ]);
    // One added while none is in use is the one in use.
    const added = await addOfficeMac(core, token, "llama3.2:3b");
    expect(
      added.json<ModelsInfo>().sources.map((source) => source.inUse),
    ).toEqual([false, true]);
  });

  it("gives a source not in use by its id, for a conversation that chose it, and says when it goes", async () => {
    const { core, token, sources } = await home();
    await addOfficeMac(core, token);
    await addOpenRouter(core, token, sources);
    const [mac, router] = (await checked(core)).sources;
    const left: [string, boolean][] = [];
    core.models.onLeaving((id, wasInUse) => left.push([id, wasInUse]));

    expect(core.models.source(mac!.id)).toMatchObject({
      id: mac!.id,
      shown: { name: "Office Mac", inHome: true },
    });
    const chosen = core.models.source(router!.id);
    expect(chosen).toMatchObject({
      id: router!.id,
      model: "openai/gpt-5-mini",
      shown: { name: "OpenRouter", inHome: false },
      remote: false,
    });
    // The same connection until its model or key changes.
    expect(core.models.source(router!.id)?.connection).toBe(
      chosen!.connection,
    );

    await send(core, "DELETE", `/api/models/sources/${router!.id}`, token);
    expect(core.models.source(router!.id)).toBeNull();
    expect(left).toEqual([[router!.id, false]]);
    expect(core.models.inUse()?.id).toBe(mac!.id);
  });

  it.each([
    { age: 5 * 60_000 - 1, extra: 0 },
    { age: 5 * 60_000, extra: 1 },
  ])(
    "asks $extra more provider questions when switching $age ms after a successful check",
    async ({ age, extra }) => {
      const { core, token, sources } = await home();
      await addOfficeMac(core, token);
      const fetch = sources.fetchers.internet;
      sources.fetchers.internet = async (input, init) => {
        if (new URL(String(input)).pathname.endsWith("/chat/completions")) {
          core.advance(20_000);
        }
        return fetch(input, init);
      };
      await addOpenRouter(core, token, sources);
      const [, router] = (await checked(core)).sources;
      expect(router!.check).toMatchObject({
        at: core.now().toISOString(),
        outcome: "answered",
      });
      const asked = sources.chats.length;

      core.advance(age);
      await post(core, `/api/models/sources/${router!.id}/use`, {}, { token });
      const switched = await checked(core);
      expect(switched.sources[1]).toMatchObject({ inUse: true });
      expect(sources.chats).toHaveLength(asked + extra);
    },
  );

  it("checks a provider again when its recent answer did not use the tool", async () => {
    const { core, token, sources } = await home();
    await addOfficeMac(core, token);
    sources.openRouter.answer = { callsTool: false };
    await addOpenRouter(core, token, sources);
    const [, router] = (await checked(core)).sources;
    expect(router!.check?.outcome).toBe("noTool");
    const asked = sources.chats.length;

    sources.openRouter.answer = { callsTool: true };
    await post(core, `/api/models/sources/${router!.id}/use`, {}, { token });
    expect((await checked(core)).sources[1]).toMatchObject({
      inUse: true,
      check: { outcome: "answered" },
    });
    expect(sources.chats).toHaveLength(asked + 1);
  });

  it("checks provider availability immediately when reusing a recent answer", async () => {
    const { core, token, sources } = await home();
    await addOfficeMac(core, token);
    await addOpenRouter(core, token, sources);
    const [, router] = (await checked(core)).sources;
    expect(router!.check?.outcome).toBe("answered");
    const unreachable = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    sources.fetchers.internet = unreachable;

    await post(core, `/api/models/sources/${router!.id}/use`, {}, { token });
    await vi.waitFor(() => {
      expect(core.models.info().sources[1]).toMatchObject({
        inUse: true,
        downSince: core.now().toISOString(),
        check: router!.check,
      });
    });
    expect(unreachable).toHaveBeenCalledExactlyOnceWith(
      "https://openrouter.ai/api/v1/key",
      expect.anything(),
    );
  });

  it("checks that a recently checked Ollama model is still available before asking it", async () => {
    const { core, token, sources } = await home();
    await addOpenRouter(core, token, sources);
    await addOfficeMac(core, token);
    const [, mac] = (await checked(core)).sources;
    expect(mac!.check?.outcome).toBe("answered");
    const asked = sources.chats.length;

    sources.ollama.models = sources.ollama.models.filter(
      (model) => model.name !== mac!.model,
    );
    await post(core, `/api/models/sources/${mac!.id}/use`, {}, { token });
    expect((await checked(core)).sources[1]).toMatchObject({
      inUse: true,
      check: { outcome: "failed", problem: "model" },
    });
    expect(sources.chats).toHaveLength(asked);
  });

  it("replaces a key that no longer opens", async () => {
    const { core, token, sources } = await home();
    await post(
      core,
      "/api/models/sources",
      {
        kind: "openrouter",
        key: sources.openRouter.key,
        model: "openai/gpt-5-mini",
      },
      { token },
    );
    const [source] = (await checked(core)).sources;
    core.db
      .update(modelSources)
      .set({ sealedKey: "unreadable" })
      .where(eq(modelSources.id, source!.id))
      .run();
    sources.openRouter.key = "sk-or-v1-replacement-5f2b";

    const changed = await send(
      core,
      "PATCH",
      `/api/models/sources/${source!.id}`,
      token,
      { key: sources.openRouter.key },
    );
    expect(changed.statusCode).toBe(200);
    expect((await checked(core)).sources[0]).toMatchObject({
      keyEnd: "5f2b",
      check: { outcome: "answered" },
    });
  });

  it("renames a computer and changes its model", async () => {
    const { core, token } = await home();
    await addOfficeMac(core, token);
    const [source] = (await checked(core)).sources;
    const changed = await send(
      core,
      "PATCH",
      `/api/models/sources/${source!.id}`,
      token,
      { computer: "Studio Mac", model: "llama3.2:3b" },
    );
    expect(changed.json<ModelsInfo>().sources).toMatchObject([
      {
        computer: "Studio Mac",
        model: "llama3.2:3b",
        modelName: "Llama3.2 3B",
      },
    ]);
  });

  it("discards the check still running for a model that was changed", async () => {
    const sources = fakeSources();
    sources.ollama.answer = { callsTool: false, delayMs: 250 };
    const { core, token } = await home(sources);
    await addOfficeMac(core, token);
    await vi.waitFor(() => expect(sources.chats).toHaveLength(1));
    const [source] = core.models.info().sources;
    sources.ollama.answer = { callsTool: true };

    const changed = await send(
      core,
      "PATCH",
      `/api/models/sources/${source!.id}`,
      token,
      { model: "llama3.2:3b" },
    );
    expect(changed.statusCode).toBe(200);
    expect((await checked(core)).sources[0]).toMatchObject({
      model: "llama3.2:3b",
      check: { outcome: "answered" },
    });
    expect(sources.chats.map((ask) => ask.model)).toEqual([
      "qwen3:8b",
      "llama3.2:3b",
    ]);
  });

  it("counts the last 30 calendar days across a change of the clocks", async () => {
    const sources = fakeSources();
    const core = await testCore({
      modelFetchers: sources.fetchers,
      startsAt: "2026-10-30T23:30:00.000Z",
      timeZone: null,
    });
    const { token } = await claimed(core);
    const changed = await post(
      core,
      "/api/places/home/update",
      { timeZone: "Europe/Zurich" },
      { token },
    );
    expect(changed.statusCode).toBe(200);
    await addOfficeMac(core, token);
    const [source] = (await checked(core)).sources;
    const sourceId = source!.id;
    const model = { model: "qwen3:8b", modelName: "Qwen3 8B" };
    expect(core.db.select().from(modelTokens).all()).toEqual([
      {
        day: "2026-10-31",
        sourceId,
        ...model,
        usedBy: "check",
        tokens: 46,
        lastUsedAt: core.now().getTime(),
      },
    ]);
    core.db
      .insert(modelTokens)
      .values([
        { day: "2026-10-01", sourceId, ...model, usedBy: "check", tokens: 100 },
        { day: "2026-10-02", sourceId, ...model, usedBy: "check", tokens: 20 },
      ])
      .run();
    const info = core.models.info();
    expect(info.usage.days.at(-1)).toBe("2026-10-31");
    expect(info.sources[0]?.tokens).toEqual({
      today: 46,
      month: 66,
    });
  });

  it("keeps the tokens of a source's earlier models apart from its model now", async () => {
    const { core, token } = await home();
    await addOfficeMac(core, token);
    const [source] = (await checked(core)).sources;
    const sourceId = source!.id;
    const qwen = { sourceId, model: "qwen3:8b", modelName: "Qwen3 8B" };
    core.models.count(qwen, "sanctum.example", { read: 900, written: 100 });
    // Counted before models were kept, on the first of the 30 days.
    const first = core.models.info().usage.days[0]!;
    core.db
      .insert(modelTokens)
      .values({ day: first, sourceId, usedBy: "check", tokens: 7 })
      .run();

    const changed = await send(
      core,
      "PATCH",
      `/api/models/sources/${sourceId}`,
      token,
      { model: "llama3.2:3b" },
    );
    expect(changed.statusCode).toBe(200);
    const { sources, usage } = await checked(core);
    const llamaCheck = usage.models[0]!.tokens.at(-1)!;
    expect(llamaCheck).toBeGreaterThan(0);
    expect(sources[0]).toMatchObject({
      modelName: "Llama3.2 3B",
      tokens: { today: llamaCheck, month: llamaCheck },
    });
    // The model now first, then the earlier ones, the most recent first.
    expect(
      usage.models.map(({ id, model, modelName, tokens }) => ({
        id,
        model,
        modelName,
        today: tokens.at(-1),
      })),
    ).toEqual([
      {
        id: sourceId,
        model: "llama3.2:3b",
        modelName: "Llama3.2 3B",
        today: llamaCheck,
      },
      {
        id: sourceId,
        model: "qwen3:8b",
        modelName: "Qwen3 8B",
        today: expect.any(Number),
      },
      { id: sourceId, model: "", modelName: "", today: 0 },
    ]);
    const qwenTokens = usage.models[1]!.tokens.at(-1)!;
    expect(qwenTokens).toBeGreaterThanOrEqual(1_000);
    expect(usage.sources).toEqual([
      {
        id: sourceId,
        tokens: [7, ...Array(28).fill(0), llamaCheck + qwenTokens],
      },
    ]);
  });

  it("asks nothing of a local model that has become a remote alias, and says why", async () => {
    const { core, token, sources } = await home();
    await addOfficeMac(core, token);
    const [source] = (await checked(core)).sources;
    sources.ollama.models.find(
      (choice) => choice.name === source!.model,
    )!.remote_host = "https://ollama.com";
    await post(core, `/api/models/sources/${source!.id}/check`, {}, { token });
    expect((await checked(core)).sources[0]?.check).toMatchObject({
      outcome: "failed",
      problem: "remote",
    });
    expect(sources.chats).toHaveLength(1);
    // Held back until it runs in the home again, and shown as not answering.
    expect(core.models.inUse()).toMatchObject({
      remote: true,
      shown: { downSince: core.now().toISOString() },
    });

    delete sources.ollama.models.find(
      (choice) => choice.name === source!.model,
    )!.remote_host;
    await post(core, `/api/models/sources/${source!.id}/check`, {}, { token });
    await checked(core);
    expect(core.models.inUse()?.remote).toBe(false);
    expect(core.models.inUse()?.shown.downSince).toBeUndefined();
  });

  it("detects a cloud alias and its return to local Ollama in the background", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const { core, token, sources } = await home();
      expect((await addOfficeMac(core, token)).statusCode).toBe(200);
      const [source] = (await checked(core)).sources;
      const model = sources.ollama.models.find(
        ({ name }) => name === source!.model,
      )!;
      model.remote_host = "https://ollama.com";
      sources.chats.length = 0;

      await vi.advanceTimersByTimeAsync(60_000);
      expect(core.models.info().sources[0]).toMatchObject({
        remote: true,
        check: source!.check,
        downSince: expect.any(String),
      });
      const turn = core.turns.open({
        appId: assistantAppId,
        who: { actor: "user" },
      });
      try {
        const handle = turn.open(
          { messages: [{ role: "user", content: "Make it cosy" }] },
          () => ({ signal: new AbortController().signal, done: vi.fn() }),
        );
        expect(await turn.read(handle, 0)).toEqual([
          { type: "end", stop: "unavailable", tokens: { read: 0, written: 0 } },
        ]);
        expect(sources.chats).toEqual([]);
      } finally {
        turn.end();
      }

      delete model.remote_host;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(core.models.info().sources[0]).toMatchObject({
        remote: false,
        check: source!.check,
      });
      expect(core.models.info().sources[0]?.downSince).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says since when the source in use hasn't answered", async () => {
    const { core, token, sources } = await home();
    await addOfficeMac(core, token);
    await checked(core);
    sources.ollama.up = false;
    await post(
      core,
      `/api/models/sources/${core.models.info().sources[0]!.id}/check`,
      {},
      { token },
    );
    let [source] = (await checked(core)).sources;
    expect(source).toMatchObject({
      check: { outcome: "failed", problem: "unreachable", tokens: 0 },
      downSince: "2026-10-26T12:00:00.000Z",
    });
    // Apps see it too, as the Assistant's page says it.
    expect(core.models.inUse()?.shown).toEqual({
      name: "Office Mac",
      model: "Qwen3 8B",
      inHome: true,
      downSince: "2026-10-26T12:00:00.000Z",
    });
    sources.ollama.up = true;
    await post(core, `/api/models/sources/${source!.id}/check`, {}, { token });
    [source] = (await checked(core)).sources;
    expect(source!.downSince).toBeUndefined();
    expect(core.models.inUse()?.shown.downSince).toBeUndefined();
  });

  it("keeps the sources across a restart", async () => {
    const { core, token, sources } = await home();
    await addOfficeMac(core, token);
    await checked(core);
    await core.stop();
    const again = await testCore({
      dataDir: core.dataDir,
      modelFetchers: sources.fetchers,
    });
    expect(again.models.info().sources).toMatchObject([
      { modelName: "Qwen3 8B", inUse: true, check: { outcome: "answered" } },
    ]);
  });
});

describe("Anthropic model discovery", () => {
  it.each([
    { data: [], has_more: false },
    {},
    { data: [{ display_name: "Claude" }] },
    { data: [{ id: "" }] },
  ])(
    "distinguishes an empty model list from a malformed page (%j)",
    async (page) => {
      const sources = fakeSources();
      sources.fetchers.internet = async () => Response.json(page);
      const { core, token } = await home(sources);

      const look = await post(
        core,
        "/api/models/look",
        { kind: "anthropic", key: sources.anthropic.key },
        { token },
      );
      expect(look.json<ModelSourceLook>()).toEqual(
        page.data?.length === 0
          ? { found: true, models: [] }
          : { found: false, problem: "answer" },
      );
    },
  );
});

describe("model lists", () => {
  it("stops reading a list as soon as it exceeds the byte limit", async () => {
    const sources = fakeSources();
    const { core, token } = await home(sources);
    const look = () =>
      post(
        core,
        "/api/models/look",
        { kind: "openai", key: sources.openAi.key },
        { token },
      );

    expect((await look()).json<ModelSourceLook>()).toMatchObject({
      found: true,
    });
    const cancel = vi.fn();
    const chunk = new Uint8Array(maxResponseBytes / 2).fill(32);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.enqueue(chunk.subarray(0, 1));
      },
      cancel,
    });
    sources.fetchers.internet = async () => new Response(body);

    expect((await look()).json<ModelSourceLook>()).toEqual({
      found: false,
      problem: "answer",
    });
    expect(cancel).toHaveBeenCalledOnce();
  });
});
