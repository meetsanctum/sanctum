import type { ModelAnswerPiece } from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkedEndpointOf } from "../src/models/endpoints.js";
import type { SourceInUse } from "../src/models/models.js";
import { createTurns } from "../src/models/turns.js";
import { fakeSources, officeMac } from "./models-support.js";

// A turn and the source it asks: the one in use or the one its
// conversation chose, it stays with the one it first asked, and asks nothing
// of a model in the home that now runs on ollama.com.

function setUp(options: { sourceId?: string } = {}) {
  const sources = fakeSources();
  sources.ollama.answer = { text: ["Done."] };
  const officeMacSource: SourceInUse = {
    id: "office-mac",
    connection: Symbol(),
    model: "qwen3:8b",
    shown: { name: "Office Mac", model: "Qwen3 8B", inHome: true },
    detail: { kind: "computer", model: "Qwen3 8B", computer: "Office Mac" },
    remote: false,
    endpoint: () =>
      checkedEndpointOf(
        { kind: "computer", address: { host: officeMac, port: 11434 } },
        sources.fetchers,
        "qwen3:8b",
      ),
  };
  let inUse: SourceInUse | null = officeMacSource;
  // Sources not in use, by id.
  const others = new Map<string, SourceInUse>();
  const turns = createTurns({
    models: {
      inUse: () => inUse,
      source: (id) => (id === inUse?.id ? inUse : (others.get(id) ?? null)),
      count: vi.fn(),
      onLeaving: vi.fn(),
    },
    record: () => "turn",
    log: vi.fn(),
  });
  const turn = turns.open({
    appId: "sanctum.example",
    who: { actor: "user" },
    ...(options.sourceId ? { sourceId: options.sourceId } : {}),
  });
  const answer = async () => {
    const handle = turn.open(
      { messages: [{ role: "user", content: "Make it cosy" }] },
      () => ({ signal: new AbortController().signal, done: vi.fn() }),
    );
    const pieces: ModelAnswerPiece[] = [];
    while (pieces.at(-1)?.type !== "end") {
      pieces.push(...(await turn.read(handle, pieces.length)));
    }
    return pieces.at(-1);
  };
  return {
    sources,
    officeMacSource,
    turn,
    answer,
    use: (source: SourceInUse | null) => (inUse = source),
    others,
  };
}

let ending: (() => void) | undefined;
afterEach(() => ending?.());

describe("a turn's source", () => {
  it("stays the one it first asked, even when the household switches", async () => {
    const { sources, officeMacSource, turn, answer, use } = setUp();
    ending = () => turn.end();
    expect(await answer()).toMatchObject({ type: "end", stop: "done" });

    use({
      ...officeMacSource,
      id: "openrouter",
      connection: Symbol(),
      shown: { name: "OpenRouter", model: "Haiku", inHome: false },
    });

    expect(await answer()).toMatchObject({ type: "end", stop: "unavailable" });
    expect(sources.chats).toHaveLength(1);
  });

  it("asks the source its conversation chose, and names it to the app", async () => {
    const { sources, officeMacSource, turn, answer, use, others } = setUp({
      sourceId: "living-room-mac",
    });
    ending = () => turn.end();
    others.set("living-room-mac", {
      ...officeMacSource,
      id: "living-room-mac",
      connection: Symbol(),
      shown: { name: "Living Room Mac", model: "Qwen3 8B", inHome: true },
    });
    // What the household uses is none of this conversation's.
    use(null);

    expect(turn.source()).toEqual({
      name: "Living Room Mac",
      model: "Qwen3 8B",
      inHome: true,
    });
    expect(await answer()).toMatchObject({ type: "end", stop: "done" });
    expect(sources.chats).toHaveLength(1);
  });

  it("answers nothing once the source its conversation chose is gone", async () => {
    const { sources, turn, answer } = setUp({ sourceId: "removed" });
    ending = () => turn.end();

    expect(turn.source()).toBeNull();
    expect(await answer()).toMatchObject({ type: "end", stop: "unavailable" });
    expect(sources.chats).toEqual([]);
  });

  it("asks nothing of a model that now runs on ollama.com", async () => {
    const { sources, officeMacSource, turn, answer, use } = setUp();
    ending = () => turn.end();
    use({ ...officeMacSource, remote: true });

    expect(await answer()).toMatchObject({ type: "end", stop: "unavailable" });
    expect(sources.chats).toEqual([]);
  });

  it("verifies locality again before retrying a failed Ollama request", async () => {
    const { sources, turn, answer } = setUp();
    ending = () => turn.end();
    const fetchHome = sources.fetchers.home;
    const chat = vi.fn(() => {
      sources.ollama.models[0]!.remote_host = "https://ollama.com";
      return Response.json(
        { error: "busy" },
        {
          status: 503,
          headers: { "retry-after": "0" },
        },
      );
    });
    sources.fetchers.home = async (input, init) =>
      String(input).endsWith("/v1/chat/completions")
        ? chat()
        : fetchHome(input, init);

    expect(await answer()).toMatchObject({ type: "end", stop: "unavailable" });
    expect(chat).toHaveBeenCalledOnce();
    expect(sources.requests.map(({ url }) => new URL(url).pathname)).toEqual([
      "/api/tags",
      "/api/tags",
    ]);
  });
});
