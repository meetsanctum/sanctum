import {
  defineAction,
  defineApp,
  modelsUsePermission,
  type ModelAnswerPiece,
  type ModelMessage,
  type ModelSourceLook,
  type ModelTool,
} from "@meetsanctum/app-sdk";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  ask,
  maxResponseBytes,
  type ModelPiece,
} from "../src/models/client.js";
import type { KeptAnswers } from "../src/models/conversation.js";
import { endpointOf } from "../src/models/endpoints.js";
import { fakeSources, type FakeSources } from "./models-support.js";
import { claimed, post, testCore, type TestCore } from "./support.js";

// Anthropic as a provider: Claude through the AI SDK's Anthropic provider,
// with the key sent only to Anthropic, Claude's thinking given back as it
// came within a turn, and what it reads from its cache counted with the rest.

// Asks Claude, runs the tool it called, and asks again with the result, as
// an assistant's turn does.
const loop = defineAction({
  id: "example.loop",
  title: "Ask, use a tool, ask again",
  tier: "read",
  turn: true,
  input: z.object({}),
  output: z.unknown(),
  async run(ctx) {
    const messages: ModelMessage[] = [
      { role: "system", content: "You run a home." },
      { role: "user", content: "Lights on" },
    ];
    const tools = [
      {
        name: "lights",
        description: "Turns lights on or off.",
        input: { type: "object", properties: {} },
      },
    ];
    const first: ModelAnswerPiece[] = [];
    for await (const piece of ctx.models.answer({ messages, tools })) {
      first.push(piece);
    }
    const calls = first
      .filter((piece) => piece.type === "tool")
      .map(({ type: _type, ...call }) => call);
    const text = first
      .map((piece) => (piece.type === "text" ? piece.text : ""))
      .join("");
    return ctx.models
      .answer({
        messages: [
          ...messages,
          { role: "assistant", content: text, toolCalls: calls },
          ...calls.map((call) => ({
            role: "tool" as const,
            toolCallId: call.id,
            content: call.unparsed ? "The input must be a JSON object." : "On",
          })),
        ],
        tools,
      })
      .text();
  },
});

const example = defineApp({
  id: "sanctum.example",
  name: "Example",
  version: "0.1.0",
  core: "^2.0.0",
  permissions: [
    { id: modelsUsePermission, reason: "To answer you.", needed: true },
  ],
  actions: [loop],
  events: [],
});

async function home(sources: FakeSources = fakeSources()) {
  const core = await testCore({
    modelFetchers: sources.fetchers,
    apps: [{ app: example, origin: "official" }],
  });
  const { token } = await claimed(core);
  return { core, token, sources };
}

async function checked(core: TestCore) {
  await vi.waitFor(() => {
    expect(core.models.info().sources.some((each) => each.checking)).toBe(
      false,
    );
  });
  return core.models.info();
}

function askClaude(
  sources: FakeSources,
  messages: Parameters<typeof ask>[1]["messages"],
  kept?: KeptAnswers,
  tools: ModelTool[] = [
    {
      name: "lights",
      description: "Turns lights on or off.",
      input: { type: "object", properties: { to: { type: "string" } } },
    },
  ],
  onFirstPiece?: () => void,
) {
  return ask(
    endpointOf(
      { kind: "anthropic", key: sources.anthropic.key },
      sources.fetchers,
    ),
    { model: "claude-sonnet-5-5", messages, tools, maxTokens: 512 },
    {
      signal: AbortSignal.timeout(5_000),
      firstPieceMs: 5_000,
      ...(onFirstPiece ? { onFirstPiece } : {}),
      ...(kept ? { kept } : {}),
    },
  );
}

async function answer(...args: Parameters<typeof askClaude>) {
  const pieces: ModelPiece[] = [];
  for await (const piece of askClaude(...args)) {
    pieces.push(piece);
  }
  return pieces;
}

describe("Anthropic as a source", () => {
  it("lists the models a key may use, and refuses a key that opens nothing", async () => {
    const { core, token, sources } = await home();

    const look = await post(
      core,
      "/api/models/look",
      { kind: "anthropic", key: sources.anthropic.key },
      { token },
    );
    expect(look.json<ModelSourceLook>()).toEqual({
      found: true,
      models: [
        { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
        { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
      ],
    });

    const wrong = await post(
      core,
      "/api/models/look",
      { kind: "anthropic", key: "sk-ant-api03-not-this-one" },
      { token },
    );
    expect(wrong.json<ModelSourceLook>()).toEqual({
      found: false,
      problem: "key",
    });
  });

  it("is added and checked, with the key sent only to Anthropic", async () => {
    const { core, token, sources } = await home();
    sources.anthropic.answer = { callsTool: true, thinks: true };

    const added = await post(
      core,
      "/api/models/sources",
      {
        kind: "anthropic",
        key: sources.anthropic.key,
        model: "claude-sonnet-5-5",
      },
      { token },
    );
    expect(added.statusCode).toBe(200);
    const [source] = (await checked(core)).sources;

    expect(source).toMatchObject({
      kind: "anthropic",
      modelName: "Claude Sonnet 5.5",
      keyEnd: "7c1d",
      check: { outcome: "answered" },
      // What it read, from its cache too, and what it wrote.
      tokens: { today: 48 },
    });
    expect(core.models.inUse()?.shown).toEqual({
      name: "Anthropic",
      model: "Claude Sonnet 5.5",
      inHome: false,
    });
    const [asked] = sources.chats as Record<string, unknown>[];
    expect(asked).toMatchObject({
      model: "claude-sonnet-5-5",
      max_tokens: 1024,
      stream: true,
      system: [
        expect.objectContaining({
          text: expect.stringContaining("Call get_time"),
        }),
      ],
      messages: [
        {
          role: "user",
          content: [{ type: "text", text: "What time is it?" }],
        },
      ],
      tools: [{ name: "get_time", input_schema: { type: "object" } }],
      cache_control: { type: "ephemeral" },
    });
    expect(JSON.stringify(asked)).not.toContain(sources.anthropic.key);
    expect(sources.requests).not.toHaveLength(0);
    for (const request of sources.requests) {
      expect(new URL(request.url).host).toBe("api.anthropic.com");
      expect(request.apiKey).toBe(sources.anthropic.key);
      expect(request.authorization).toBeUndefined();
    }
  });

  it("takes neither its address nor its key from the environment", async () => {
    const sources = fakeSources();
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://other.example/v1");
    vi.stubEnv("ANTHROPIC_API_KEY", "another-key");
    try {
      await answer(sources, [{ role: "user", content: "Hi" }]);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(sources.requests).toEqual([
      expect.objectContaining({
        url: "https://api.anthropic.com/v1/messages",
        apiKey: sources.anthropic.key,
        redirect: "error",
      }),
    ]);
  });

  it("says a check whose model declined failed", async () => {
    const { core, token, sources } = await home();
    sources.anthropic.answer = { stopReason: "refusal" };

    await post(
      core,
      "/api/models/sources",
      {
        kind: "anthropic",
        key: sources.anthropic.key,
        model: "claude-sonnet-5-5",
      },
      { token },
    );
    const [source] = (await checked(core)).sources;

    expect(source).toMatchObject({
      check: { outcome: "failed", problem: "answer" },
      tokens: { today: 48 },
    });
  });
});

describe("a turn with Claude", () => {
  it.each([
    { input: "valid", toolArguments: "{}" },
    { input: "malformed", toolArguments: '{"to":"on"}}' },
  ])(
    "gives Claude's thinking back when the app answers a call with $input input",
    async ({ toolArguments }) => {
      const { core, token, sources } = await home();
      sources.anthropic.answer = { callsTool: true, thinks: true };
      await post(
        core,
        "/api/models/sources",
        {
          kind: "anthropic",
          key: sources.anthropic.key,
          model: "claude-sonnet-5-5",
        },
        { token },
      );
      await checked(core);
      sources.chats.length = 0;
      sources.anthropic.answer.toolArguments = toolArguments;

      let asked = 0;
      const fetchers = sources.fetchers.internet;
      sources.fetchers.internet = async (input, init) => {
        if (String(input).endsWith("/v1/messages") && (asked += 1) === 2) {
          sources.anthropic.answer = { text: ["Done."] };
        }
        return fetchers(input, init);
      };
      const called = await post(
        core,
        "/api/apps/sanctum.example/actions/example.loop",
        {},
        { token },
      );

      expect(called.json()).toBe("Done.");
      const [, again] = sources.chats as { messages: { role: string }[] }[];
      expect(again?.messages[1]).toEqual({
        role: "assistant",
        content: [
          { type: "thinking", thinking: "", signature: "sig-thought-1" },
          expect.objectContaining({ type: "text", text: "It's noon." }),
          { type: "tool_use", id: "toolu_1", name: "lights", input: {} },
        ],
      });
    },
  );

  it.each(["model", "key"] as const)(
    "refuses to send the next answer after a change to the selected source's %s",
    async (changed) => {
      const { core, token, sources } = await home();
      const added = await post(
        core,
        "/api/models/sources",
        {
          kind: "anthropic",
          key: sources.anthropic.key,
          model: "claude-sonnet-5-5",
        },
        { token },
      );
      expect(added.statusCode).toBe(200);
      const [source] = (await checked(core)).sources;
      sources.anthropic.answer = { callsTool: true, thinks: true };
      const turn = core.turns.open({
        appId: "sanctum.example",
        who: { actor: "user" },
      });
      const tools = [
        { name: "lights", description: "Turn on the lights.", input: {} },
      ];
      const reply = async (messages: ModelMessage[]) => {
        const handle = turn.open({ messages, tools }, () => ({
          signal: new AbortController().signal,
          done: vi.fn(),
        }));
        const pieces: ModelAnswerPiece[] = [];
        while (pieces.at(-1)?.type !== "end") {
          pieces.push(...(await turn.read(handle, pieces.length)));
        }
        return pieces;
      };
      const messages: ModelMessage[] = [{ role: "user", content: "Lights on" }];

      try {
        expect(await reply(messages)).toContainEqual({
          type: "tool",
          id: "toolu_1",
          name: "lights",
          input: {},
        });
        if (changed === "key")
          sources.anthropic.key = "sk-ant-api03-new-test-key";
        sources.anthropic.answer = { text: ["Done."] };
        const result = await core.server.inject({
          method: "PATCH",
          url: `/api/models/sources/${source!.id}`,
          headers: { authorization: `Bearer ${token}` },
          payload:
            changed === "model"
              ? { model: "claude-haiku-5-5" }
              : { key: sources.anthropic.key },
        });
        expect(result.statusCode).toBe(200);
        await checked(core);
        sources.chats.length = 0;

        expect(
          await reply([
            ...messages,
            {
              role: "assistant",
              content: "It's noon.",
              toolCalls: [{ id: "toolu_1", name: "lights", input: {} }],
            },
            { role: "tool", toolCallId: "toolu_1", content: "On" },
          ]),
        ).toEqual([
          { type: "end", stop: "unavailable", tokens: { read: 0, written: 0 } },
        ]);
        expect(sources.chats).toEqual([]);
      } finally {
        turn.end();
      }
    },
  );
});

describe("Claude's answers", () => {
  it("stream text, then the tool call whole, then the end", async () => {
    const sources = fakeSources();
    let release!: () => void;
    const rest = new Promise<void>((resolve) => {
      release = resolve;
    });
    sources.anthropic.answer = {
      callsTool: true,
      toolArguments: '{"to":"on"}',
      tokens: { read: 100, written: 12 },
      afterFirstText: rest,
    };

    const stream = askClaude(sources, [{ role: "user", content: "Lights on" }]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const first = await Promise.race([
        stream.next(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Claude did not stream its first text")),
            1_000,
          );
        }),
      ]);
      expect(first).toEqual({
        done: false,
        value: { type: "text", text: "It's " },
      });
      release();

      const remaining: ModelPiece[] = [];
      for await (const piece of stream) remaining.push(piece);
      expect(remaining).toEqual([
        { type: "text", text: "noon." },
        { type: "tool", id: "toolu_1", name: "lights", input: { to: "on" } },
        { type: "end", stop: "tool", tokens: { read: 110, written: 12 } },
      ]);
    } finally {
      clearTimeout(timer);
      release();
      await stream.return(undefined);
    }
  });

  it("rejects a stream with no stop reason", async () => {
    const sources = fakeSources();
    sources.anthropic.answer = { stopReason: null };
    await expect(
      answer(sources, [{ role: "user", content: "Hi" }]),
    ).rejects.toMatchObject({ problem: "answer" });
  });

  it("ends a refusal without giving the app a tool call", async () => {
    const sources = fakeSources();
    sources.anthropic.answer = { callsTool: true, stopReason: "refusal" };
    const pieces = await answer(sources, [{ role: "user", content: "Hi" }]);

    expect(pieces.map(({ type }) => type)).toEqual(["text", "text", "end"]);
    expect(pieces.at(-1)).toMatchObject({ type: "end", stop: "unavailable" });
  });

  it("rejects a stream over the response byte limit", async () => {
    const sources = fakeSources();
    sources.anthropic.answer = { text: ["x".repeat(maxResponseBytes)] };
    await expect(
      answer(sources, [{ role: "user", content: "Hi" }]),
    ).rejects.toMatchObject({
      problem: "answer",
      message: "the source's answer was too large",
    });
  });

  it("give Claude's thinking back as it came, later in the same turn", async () => {
    const sources = fakeSources();
    sources.anthropic.answer = { callsTool: true, thinks: true };
    const kept: KeptAnswers = new Map();
    const asked = [
      { role: "system" as const, content: "You run a home." },
      { role: "user" as const, content: "Lights on" },
    ];

    await answer(sources, asked, kept);
    sources.anthropic.answer = { text: ["Done."] };
    await answer(
      sources,
      [
        ...asked,
        {
          role: "assistant",
          content: "It's noon.",
          toolCalls: [{ id: "toolu_1", name: "lights", input: {} }],
        },
        { role: "tool", toolCallId: "toolu_1", content: "On" },
      ],
      kept,
    );

    const second = sources.chats[1] as { system: unknown; messages: unknown[] };
    expect(second.system).toEqual([{ type: "text", text: "You run a home." }]);
    expect(second.messages).toEqual([
      { role: "user", content: [{ type: "text", text: "Lights on" }] },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "", signature: "sig-thought-1" },
          expect.objectContaining({ type: "text", text: "It's noon." }),
          { type: "tool_use", id: "toolu_1", name: "lights", input: {} },
        ],
      },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "toolu_1", content: "On" },
        ],
      },
    ]);
  });

  it("stop at the limit without a tool call cut short", async () => {
    const sources = fakeSources();
    sources.anthropic.answer = {
      callsTool: true,
      toolArguments: '{"to":',
      stopReason: "max_tokens",
    };

    const pieces = await answer(sources, [{ role: "user", content: "Hi" }]);

    expect(pieces.filter((piece) => piece.type === "tool")).toEqual([]);
    expect(pieces.at(-1)).toMatchObject({ type: "end", stop: "limit" });
  });

  it.each([
    { edit: "unchanged", input: '{"to":"on"}}', keepsThinking: true },
    { edit: "edited", input: '{"to":"off"}}', keepsThinking: false },
  ])(
    "gives back a malformed call with empty input and its thinking only when $edit",
    async ({ input, keepsThinking }) => {
      const sources = fakeSources();
      sources.anthropic.answer = {
        callsTool: true,
        thinks: true,
        toolArguments: '{"to":"on"}}',
      };
      const kept: KeptAnswers = new Map();
      const asked = [
        { role: "system" as const, content: "You run a home." },
        { role: "user" as const, content: "Lights on" },
      ];

      const pieces = await answer(sources, asked, kept);
      expect(pieces.filter((piece) => piece.type === "tool")).toEqual([
        {
          type: "tool",
          id: "toolu_1",
          name: "lights",
          input: '{"to":"on"}}',
          unparsed: true,
        },
      ]);
      expect(pieces.at(-1)).toMatchObject({ type: "end", stop: "tool" });

      sources.anthropic.answer = { text: ["Done."] };
      await answer(
        sources,
        [
          ...asked,
          {
            role: "assistant",
            content: "It's noon.",
            toolCalls: [
              { id: "toolu_1", name: "lights", input, unparsed: true },
            ],
          },
          {
            role: "tool",
            toolCallId: "toolu_1",
            content: "The input must be a JSON object.",
          },
        ],
        kept,
      );
      const second = sources.chats[1] as { messages: unknown[] };
      expect(second.messages[1]).toEqual({
        role: "assistant",
        content: [
          ...(keepsThinking
            ? [{ type: "thinking", thinking: "", signature: "sig-thought-1" }]
            : []),
          expect.objectContaining({ type: "text", text: "It's noon." }),
          { type: "tool_use", id: "toolu_1", name: "lights", input: {} },
        ],
      });
    },
  );

  it.each([
    { read: 40, written: -1 },
    { read: -1, written: 6 },
  ])(
    "rejects negative Claude token counts before giving the app a tool call (%j)",
    async (tokens) => {
      const sources = fakeSources();
      sources.anthropic.answer = { callsTool: true, tokens };
      const pieces: ModelPiece[] = [];
      const read = async () => {
        for await (const piece of askClaude(sources, [
          { role: "user", content: "Hi" },
        ])) {
          pieces.push(piece);
        }
      };
      await expect(read()).rejects.toMatchObject({
        problem: "answer",
        message: "invalid token counts",
      });
      expect(pieces.map(({ type }) => type)).toEqual(["text", "text"]);
    },
  );

  it.each(["system", "tools", "user", "assistant"] as const)(
    "leave out kept thinking when the app changes the %s",
    async (changed) => {
      const sources = fakeSources();
      sources.anthropic.answer = { callsTool: true, thinks: true };
      const kept: KeptAnswers = new Map();
      const initial: ModelMessage[] = [
        { role: "system", content: "You run a home." },
        { role: "user", content: "Lights on" },
      ];
      await answer(sources, initial, kept);

      sources.anthropic.answer = { text: ["Done."] };
      const assistant = changed === "assistant" ? "Edited text." : "It's noon.";
      await answer(
        sources,
        [
          {
            role: "system",
            content: changed === "system" ? "Be brief." : initial[0]!.content,
          },
          {
            role: "user",
            content: changed === "user" ? "Lights off" : initial[1]!.content,
          },
          {
            role: "assistant",
            content: assistant,
            toolCalls: [{ id: "toolu_1", name: "lights", input: {} }],
          },
          { role: "tool", toolCallId: "toolu_1", content: "On" },
        ],
        kept,
        changed === "tools" ? [] : undefined,
      );

      const second = sources.chats[1] as { messages: unknown[] };
      expect(second.messages[1]).toEqual({
        role: "assistant",
        content: [
          { type: "text", text: assistant },
          { type: "tool_use", id: "toolu_1", name: "lights", input: {} },
        ],
      });
    },
  );

  it("say a key that opens nothing is the key's problem", async () => {
    const sources = fakeSources();
    const pieces = ask(
      endpointOf({ kind: "anthropic", key: "sk-ant-wrong" }, sources.fetchers),
      {
        model: "claude-sonnet-5-5",
        messages: [{ role: "user", content: "Hi" }],
        maxTokens: 64,
      },
      { signal: AbortSignal.timeout(5_000), firstPieceMs: 5_000 },
    );

    await expect(pieces.next()).rejects.toMatchObject({ problem: "key" });
  });
});

describe("the conversation Claude reads", () => {
  it("has the system prompt apart, a later one as the household's words, and tool results together", async () => {
    const sources = fakeSources();
    sources.anthropic.answer = { text: ["Done."] };
    await answer(
      sources,
      [
        { role: "system", content: "You run a home." },
        { role: "user", content: "Lights on, and the fan" },
        {
          role: "assistant",
          content: "",
          toolCalls: [
            { id: "a", name: "lights", input: { to: "on" } },
            { id: "b", name: "lights", input: null },
          ],
        },
        { role: "tool", toolCallId: "a", content: "On" },
        { role: "tool", toolCallId: "b", content: "Running" },
        { role: "system", content: "Answer briefly." },
      ],
      undefined,
    );
    const [asked] = sources.chats as { system: unknown; messages: unknown }[];
    expect(asked?.system).toEqual([
      expect.objectContaining({ type: "text", text: "You run a home." }),
    ]);
    expect(asked?.messages).toEqual([
      {
        role: "user",
        content: [{ type: "text", text: "Lights on, and the fan" }],
      },
      {
        role: "assistant",
        content: [
          { type: "tool_use", id: "a", name: "lights", input: { to: "on" } },
          {
            type: "tool_use",
            id: "b",
            name: "lights",
            input: { rawInvalidInput: null },
          },
        ],
      },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "a", content: "On" },
          { type: "tool_result", tool_use_id: "b", content: "Running" },
          { type: "text", text: "Answer briefly." },
        ],
      },
    ]);
  });
});
