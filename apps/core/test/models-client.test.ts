import { describe, expect, it, vi } from "vitest";

import {
  AddressProblem,
  isHomeAddress,
  parseAddress,
  resolveHomeAddress,
} from "../src/models/addresses.js";
import { checkSource } from "../src/models/check.js";
import {
  ask as askSource,
  maxToolCalls,
  ModelError,
  type ModelEndpoint,
  type ModelPiece,
  type ModelRequest,
} from "../src/models/client.js";
import type { KeptAnswers } from "../src/models/conversation.js";
import { ollamaModelName } from "../src/models/endpoints.js";

// The pieces of reaching a model: where a computer in the home may be, how
// an Ollama tag reads, and how a streamed answer becomes pieces.

describe("a computer's address", () => {
  it("takes an address, a port and a name", () => {
    expect(parseAddress("192.168.1.40")).toEqual({
      name: "192.168.1.40",
      port: 11434,
    });
    expect(parseAddress(" 192.168.1.40:11500 ")).toEqual({
      name: "192.168.1.40",
      port: 11500,
    });
    expect(parseAddress("[fd00::5]:8080")).toEqual({
      name: "fd00::5",
      port: 8080,
    });
    expect(parseAddress("office-mac.local")).toEqual({
      name: "office-mac.local",
      port: 11434,
    });
    const name = [
      "a".repeat(63),
      "b".repeat(63),
      "c".repeat(63),
      "d".repeat(61),
    ].join(".");
    expect(parseAddress(`${name}:65535`)).toEqual({ name, port: 65535 });
  });

  it("refuses a URL, a path or a port out of range", () => {
    for (const typed of [
      "http://192.168.1.40",
      "192.168.1.40/v1",
      "192.168.1.40:0",
      "192.168.1.40:70000",
      "user@192.168.1.40",
      "[fd00::5%en0]",
      "",
    ]) {
      expect(() => parseAddress(typed), typed).toThrow(AddressProblem);
    }
  });

  it("is on the home's network only", () => {
    for (const address of [
      "10.0.0.2",
      "172.20.1.1",
      "192.168.1.40",
      "fd12::1",
    ]) {
      expect(isHomeAddress(address), address).toBe(true);
    }
    for (const address of [
      "8.8.8.8",
      "127.0.0.1",
      "::1",
      "100.64.0.1",
      "fe80::1",
      "fd00::5%en0",
    ]) {
      expect(isHomeAddress(address), address).toBe(false);
    }
  });

  it("takes a name's address in the home, once", async () => {
    await expect(
      resolveHomeAddress("office-mac.local", async () => [
        "8.8.8.8",
        "192.168.1.40",
      ]),
    ).resolves.toEqual({ host: "192.168.1.40", port: 11434 });
    await expect(
      resolveHomeAddress("example.com", async () => ["93.184.215.14"]),
    ).rejects.toMatchObject({ problem: "refused" });
    await expect(
      resolveHomeAddress("nowhere.local", async () => {
        throw new Error("ENOTFOUND");
      }),
    ).rejects.toMatchObject({ problem: "unreachable" });
  });
});

describe("Ollama's model names", () => {
  it("reads as people write them", () => {
    expect(ollamaModelName("qwen3:8b")).toBe("Qwen3 8B");
    expect(ollamaModelName("llama3.2:3b")).toBe("Llama3.2 3B");
    expect(ollamaModelName("gemma3:latest")).toBe("Gemma3");
    expect(ollamaModelName("gemma3:4b-it-qat")).toBe("Gemma3 4b-it-qat");
    expect(ollamaModelName("mistral")).toBe("Mistral");
  });
});

describe("the client", () => {
  const endpoint = (body: string, status = 200): ModelEndpoint => ({
    api: "compatible",
    baseUrl: "http://192.168.1.40:11434/v1",
    fetch: (async () =>
      new Response(body, {
        status,
        headers: { "content-type": "text/event-stream" },
      })) as typeof fetch,
  });
  const request: ModelRequest = {
    model: "qwen3:8b",
    messages: [{ role: "user", content: "Hi" }],
    tools: [
      {
        name: "lights",
        description: "Turns the lights on or off.",
        input: { type: "object", properties: { to: { type: "string" } } },
      },
    ],
    maxTokens: 64,
  };
  const options = () => ({
    signal: AbortSignal.timeout(5_000),
    firstPieceMs: 5_000,
  });
  const collect = async (stream: AsyncIterable<ModelPiece>) => {
    const pieces: ModelPiece[] = [];
    for await (const piece of stream) pieces.push(piece);
    return pieces;
  };
  const ask = (body: string, status?: number) =>
    collect(askSource(endpoint(body, status), request, options()));

  it("streams text, then each tool call whole, then the end", async () => {
    const pieces = await ask(
      [
        'data: {"choices":[{"delta":{"content":"Let me "}}]}',
        'data: {"choices":[{"delta":{"content":"look."}}]}',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"lights","arguments":"{\\"to\\":"}}]}}]}',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"on\\"}"}}]}}]}',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        'data: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":9}}',
        "data: [DONE]",
        "",
      ].join("\n\n"),
    );
    expect(pieces).toEqual([
      { type: "text", text: "Let me " },
      { type: "text", text: "look." },
      { type: "tool", id: "a", name: "lights", input: { to: "on" } },
      { type: "end", stop: "tool", tokens: { read: 120, written: 9 } },
    ]);
  });

  it("says an answer cut short by its limit", async () => {
    const pieces = await ask(
      'data: {"choices":[{"delta":{"content":"Once"},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n',
    );
    expect(pieces.at(-1)).toMatchObject({ type: "end", stop: "limit" });
  });

  it("fails an answer that breaks off", async () => {
    await expect(
      ask('data: {"choices":[{"delta":{"content":"Once"}}]}\n\n'),
    ).rejects.toMatchObject({ problem: "answer" });
  });

  it("leaves out a tool call cut short by the token limit", async () => {
    const pieces = await ask(
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"lights","arguments":"{"}}]},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n',
    );
    expect(pieces).toEqual([
      { type: "end", stop: "limit", tokens: { read: 0, written: 0 } },
    ]);
  });

  it("can follow up with the complete tool call from a truncated answer", async () => {
    const kept: KeptAnswers = new Map();
    const first = await collect(
      askSource(
        endpoint(
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"lights","arguments":"{}"}},{"index":1,"id":"b","function":{"name":"lights","arguments":"{"}}]},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n',
        ),
        request,
        { ...options(), kept },
      ),
    );
    expect(first).toEqual([
      { type: "tool", id: "a", name: "lights", input: {} },
      { type: "end", stop: "limit", tokens: { read: 0, written: 0 } },
    ]);
    const followed = await collect(
      askSource(
        endpoint(
          'data: {"choices":[{"delta":{"content":"Done."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        ),
        {
          ...request,
          messages: [
            ...request.messages,
            {
              role: "assistant",
              content: "",
              toolCalls: [{ id: "a", name: "lights", input: {} }],
            },
            { role: "tool", toolCallId: "a", content: "On" },
          ],
        },
        { ...options(), kept },
      ),
    );
    expect(followed).toContainEqual({ type: "text", text: "Done." });
  });

  it("fails a tool call to a tool it wasn't given", async () => {
    await expect(
      ask(
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"locks","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n',
      ),
    ).rejects.toMatchObject({ problem: "answer" });
  });

  // A malformed call as Claude Haiku over OpenRouter sends one: whole, with
  // a stray brace at the end.
  const strayBrace = '{"to":"on"}}';
  const malformed = (finish: string) =>
    [
      `data: ${JSON.stringify({
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: "a",
                  function: { name: "lights", arguments: "{}" },
                },
                {
                  index: 1,
                  id: "b",
                  function: { name: "lights", arguments: strayBrace },
                },
              ],
            },
          },
        ],
      })}`,
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}`,
      'data: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":9}}',
      "data: [DONE]",
      "",
    ].join("\n\n");

  it("gives the app a tool call whose input isn't JSON, as the text the model wrote", async () => {
    const pieces = await ask(malformed("tool_calls"));
    expect(pieces).toEqual([
      { type: "tool", id: "a", name: "lights", input: {} },
      {
        type: "tool",
        id: "b",
        name: "lights",
        input: strayBrace,
        unparsed: true,
      },
      { type: "end", stop: "tool", tokens: { read: 120, written: 9 } },
    ]);
  });

  it("distinguishes malformed JSON from a valid string with the same text", async () => {
    const stringTool = { ...request.tools![0]!, input: { type: "string" } };
    const pieces = await collect(
      askSource(
        endpoint(
          toolBatch([
            {
              index: 0,
              id: "a",
              function: { name: "lights", arguments: strayBrace },
            },
            {
              index: 1,
              id: "b",
              function: {
                name: "lights",
                arguments: JSON.stringify(strayBrace),
              },
            },
          ]) + finishTools,
        ),
        { ...request, tools: [stringTool] },
        options(),
      ),
    );
    expect(pieces.filter((piece) => piece.type === "tool")).toEqual([
      {
        type: "tool",
        id: "a",
        name: "lights",
        input: strayBrace,
        unparsed: true,
      },
      { type: "tool", id: "b", name: "lights", input: strayBrace },
    ]);
  });

  it("gives a malformed call back with empty input, so the model reads its error and calls again", async () => {
    const kept: KeptAnswers = new Map();
    const bodies: unknown[] = [];
    const answers = [
      malformed("tool_calls"),
      'data: {"choices":[{"delta":{"content":"Done."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
    ];
    const recorded: ModelEndpoint = {
      ...endpoint(""),
      fetch: (async (_input: unknown, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(answers.shift(), {
          headers: { "content-type": "text/event-stream" },
        });
      }) as typeof fetch,
    };
    const first = await collect(
      askSource(recorded, request, { ...options(), kept }),
    );
    // Kept as it came, to give back while the app's version matches it.
    expect(kept.size).toBe(1);
    const calls = first
      .filter((piece) => piece.type === "tool")
      .map(({ type: _type, ...call }) => call);
    const followed = await collect(
      askSource(
        recorded,
        {
          ...request,
          messages: [
            ...request.messages,
            { role: "assistant", content: "", toolCalls: calls },
            { role: "tool", toolCallId: "a", content: "On" },
            {
              role: "tool",
              toolCallId: "b",
              content: "The input must be a JSON object.",
            },
          ],
        },
        { ...options(), kept },
      ),
    );
    expect(followed).toContainEqual({ type: "text", text: "Done." });
    const { messages } = bodies[1] as { messages: unknown[] };
    expect(messages.slice(1)).toEqual([
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "a",
            type: "function",
            function: { name: "lights", arguments: "{}" },
          },
          {
            id: "b",
            type: "function",
            function: { name: "lights", arguments: "{}" },
          },
        ],
      },
      { role: "tool", tool_call_id: "a", content: "On" },
      {
        role: "tool",
        tool_call_id: "b",
        content: "The input must be a JSON object.",
      },
    ]);
  });

  it("leaves out a malformed call when the answer stops at its limit", async () => {
    const pieces = await ask(malformed("length"));
    expect(pieces).toEqual([
      { type: "tool", id: "a", name: "lights", input: {} },
      { type: "end", stop: "limit", tokens: { read: 120, written: 9 } },
    ]);
  });

  it("reports the usage of an answer it then fails", async () => {
    const reported: unknown[] = [];
    await expect(
      collect(
        askSource(
          endpoint(
            [
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"locks","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}',
              'data: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":9}}',
              "data: [DONE]",
              "",
            ].join("\n\n"),
          ),
          request,
          { ...options(), onUsage: (tokens) => reported.push(tokens) },
        ),
      ),
    ).rejects.toMatchObject({ problem: "answer" });
    expect(reported).toEqual([{ read: 120, written: 9 }]);
  });

  it("reports usage once before rejecting an unrecognized finish reason", async () => {
    const onUsage = vi.fn();
    const stream = askSource(
      endpoint(toolAnswer("unrecognized", 123)),
      request,
      { ...options(), onUsage },
    );
    await expect(stream.next()).rejects.toMatchObject({
      problem: "answer",
      message: "the source didn't complete the answer",
    });
    expect(onUsage).toHaveBeenCalledExactlyOnceWith({ read: 123, written: 6 });
  });

  it("reports usage from an OpenAI stream that fails after a tool call", async () => {
    const onUsage = vi.fn();
    const body = [
      'data: {"type":"response.output_item.done","output_index":0,"item":{"type":"function_call","id":"fc_0","call_id":"call_0","name":"lights","arguments":"{}","status":"completed"}}',
      'data: {"type":"response.failed","sequence_number":1,"response":{"error":{"code":"server_error","message":"Failed"},"usage":{"input_tokens":50,"output_tokens":7}}}',
      "",
    ].join("\n\n");
    const stream = askSource(
      { ...endpoint(body), api: "openai", key: "test" },
      request,
      {
        ...options(),
        onUsage,
      },
    );
    await expect(stream.next()).rejects.toMatchObject({ problem: "answer" });
    expect(onUsage).toHaveBeenCalledExactlyOnceWith({ read: 50, written: 7 });
  });

  const toolCalls = (count: number, name = "lights") =>
    Array.from({ length: count }, (_, index) => ({
      index,
      id: `c${index}`,
      function: { name, arguments: "{}" },
    }));
  const toolBatch = (calls: ReturnType<typeof toolCalls>) =>
    `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: calls } }] })}\n\n`;
  const finishTools =
    'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n';

  it.each([
    {
      label: "edited array with a saved answer",
      save: true,
      type: "array",
      input: [1],
      replayed: [2],
    },
    {
      label: "edited array without a saved answer",
      save: false,
      type: "array",
      input: [1],
      replayed: [2],
    },
    {
      label: "unchanged JSON-looking string",
      save: true,
      type: "string",
      input: "{}",
      replayed: "{}",
    },
    {
      label: "edited JSON-looking string",
      save: true,
      type: "string",
      input: "{}",
      replayed: "[]",
    },
  ])(
    "replays an $label as the app sent it",
    async ({ save, type, input, replayed }) => {
      const typedRequest = {
        ...request,
        tools: [{ ...request.tools![0]!, input: { type } }],
      };
      const kept: KeptAnswers | undefined = save ? new Map() : undefined;
      const asked = vi.fn();
      const source = endpoint("");
      source.fetch = async (_input, init) => {
        asked(JSON.parse(String(init?.body)));
        const body =
          asked.mock.calls.length === 1
            ? toolBatch([
                {
                  index: 0,
                  id: "a",
                  function: {
                    name: "lights",
                    arguments: JSON.stringify(input),
                  },
                },
              ]) + finishTools
            : 'data: {"choices":[{"delta":{"content":"Done."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
        return endpoint(body).fetch(_input, init);
      };
      const first = await collect(
        askSource(source, typedRequest, { ...options(), kept }),
      );
      expect(first).toContainEqual({
        type: "tool",
        id: "a",
        name: "lights",
        input,
      });

      await collect(
        askSource(
          source,
          {
            ...typedRequest,
            messages: [
              ...request.messages,
              {
                role: "assistant",
                content: "",
                toolCalls: [{ id: "a", name: "lights", input: replayed }],
              },
              { role: "tool", toolCallId: "a", content: "On" },
            ],
          },
          { ...options(), kept },
        ),
      );
      expect(
        asked.mock.lastCall?.[0].messages[1].tool_calls[0].function.arguments,
      ).toBe(JSON.stringify(replayed));
    },
  );

  it(`takes up to ${maxToolCalls} tool calls in an answer, and fails one with more`, async () => {
    const calls = (count: number) =>
      toolCalls(count)
        .map((call) => toolBatch([call]))
        .join("") + finishTools;
    const pieces = await ask(calls(maxToolCalls));
    expect(pieces.filter((piece) => piece.type === "tool")).toHaveLength(
      maxToolCalls,
    );
    await expect(ask(calls(maxToolCalls + 1))).rejects.toMatchObject({
      problem: "answer",
    });
  });

  it("rejects an oversized batch before processing any tool calls in it", async () => {
    const pieces = await ask(toolBatch(toolCalls(maxToolCalls)) + finishTools);
    expect(pieces.filter((piece) => piece.type === "tool")).toHaveLength(
      maxToolCalls,
    );

    const onFirstPiece = vi.fn();
    const stream = askSource(
      endpoint(toolBatch(toolCalls(maxToolCalls + 1)) + finishTools),
      request,
      { ...options(), onFirstPiece },
    );
    await expect(stream.next()).rejects.toMatchObject({
      problem: "answer",
      message: "too many tool calls",
    });
    expect(onFirstPiece).not.toHaveBeenCalled();
  });

  it("aborts the source request when a check exceeds the tool call limit", async () => {
    const source = endpoint("");
    const aborted = vi.fn();
    const check = new AbortController();
    source.fetch = async (_input, init) => {
      const signal = init!.signal!;
      const batches = toolCalls(maxToolCalls + 1, "get_time")
        .map((call) => toolBatch([call]))
        .join("");
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(batches));
          signal.addEventListener(
            "abort",
            () => {
              aborted(signal.reason);
              controller.error(signal.reason);
            },
            { once: true },
          );
        },
      });
      return new Response(body, {
        headers: { "content-type": "text/event-stream" },
      });
    };
    try {
      const outcome = await checkSource({
        endpoint: source,
        model: request.model,
        inHome: true,
        now: () => new Date(),
        signal: check.signal,
      });
      expect(outcome.check).toMatchObject({
        outcome: "failed",
        problem: "answer",
      });
      expect(aborted).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          problem: "answer",
          message: "too many tool calls",
        }),
      );
    } finally {
      check.abort();
    }
  });

  const toolAnswer = (stop: string, promptTokens: number | string = 40) =>
    [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"lights","arguments":"{}"}}]}}]}',
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: stop }] })}`,
      `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: promptTokens, completion_tokens: 6 } })}`,
      "data: [DONE]",
      "",
    ].join("\n\n");

  it.each(["40", -1, 1.5, Number.MAX_SAFE_INTEGER, 2 ** 53])(
    "rejects an answer with invalid usage (%j) before giving the app a tool call",
    async (count) => {
      const stream = askSource(
        endpoint(toolAnswer("tool_calls", count)),
        request,
        options(),
      );
      await expect(stream.next()).rejects.toMatchObject({ problem: "answer" });
    },
  );

  it("ends a filtered answer without delivering or keeping its tool call", async () => {
    const kept: KeptAnswers = new Map();
    const pieces = await collect(
      askSource(endpoint(toolAnswer("content_filter")), request, {
        ...options(),
        kept,
      }),
    );
    expect(pieces).toEqual([
      { type: "end", stop: "unavailable", tokens: { read: 40, written: 6 } },
    ]);
    expect(kept.size).toBe(0);
  });

  it("times out a request that hasn't received response headers", async () => {
    const caller = new AbortController();
    let started!: (signal: AbortSignal) => void;
    const sent = new Promise<AbortSignal>((resolve) => {
      started = resolve;
    });
    const source = endpoint("");
    source.fetch = async (_input, init) => {
      const signal = init!.signal!;
      return new Promise<Response>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
        started(signal);
      });
    };
    vi.useFakeTimers();
    try {
      const outcome = askSource(source, request, {
        signal: caller.signal,
        firstPieceMs: 50,
      })
        .next()
        .catch((error: unknown) => error);
      const signal = await sent;
      await vi.advanceTimersByTimeAsync(50);
      expect(signal.aborted).toBe(true);
      await expect(outcome).resolves.toMatchObject({ problem: "timeout" });
    } finally {
      caller.abort();
      vi.useRealTimers();
    }
  });

  it("fails a check whose answer is empty or calls a tool it wasn't given", async () => {
    const check = (body: string) =>
      checkSource({
        endpoint: endpoint(body),
        model: "qwen3:8b",
        inHome: true,
        now: () => new Date(),
      });
    const empty = await check("data: [DONE]\n\n");
    expect(empty.check).toMatchObject({ outcome: "failed", problem: "answer" });
    const otherTool = await check(
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"other","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":30,"completion_tokens":4}}\n\ndata: [DONE]\n\n',
    );
    expect(otherTool.check).toMatchObject({
      outcome: "failed",
      problem: "answer",
      tokens: 34,
    });
    // Counted too: the source charged for it.
    expect(otherTool.tokens).toEqual({ read: 30, written: 4 });
  });

  it("fails a check whose only answer is malformed tool input and keeps its usage", async () => {
    const result = await checkSource({
      endpoint: endpoint(
        toolBatch([
          {
            index: 0,
            id: "a",
            function: { name: "get_time", arguments: strayBrace },
          },
        ]) +
          'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":30,"completion_tokens":4}}\n\ndata: [DONE]\n\n',
      ),
      model: request.model,
      inHome: true,
      now: () => new Date(),
    });
    expect(result.check).toMatchObject({
      outcome: "failed",
      problem: "answer",
      tokens: 34,
    });
    expect(result.tokens).toEqual({ read: 30, written: 4 });
  });

  it.each([
    {
      finish: "",
      outcome: "failed",
      tokens: undefined,
    },
    {
      finish:
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      outcome: "noTool",
      tokens: undefined,
    },
    {
      finish:
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":0,"completion_tokens":0}}\n\ndata: [DONE]\n\n',
      outcome: "noTool",
      tokens: 0,
    },
  ])(
    "reports $tokens tokens for a check that ends with $outcome",
    async ({ finish, outcome, tokens }) => {
      const result = await checkSource({
        endpoint: endpoint(
          'data: {"choices":[{"delta":{"content":"Once"}}]}\n\n' + finish,
        ),
        model: "qwen3:8b",
        inHome: true,
        now: () => new Date(),
      });
      expect(result.check.outcome).toBe(outcome);
      expect(result.check.tokens).toBe(tokens);
    },
  );

  it("names a key that's refused", async () => {
    const failed = ask("{}", 401).catch((error: unknown) => error);
    await expect(failed).resolves.toBeInstanceOf(ModelError);
    await expect(failed).resolves.toMatchObject({ problem: "key" });
  });
});
