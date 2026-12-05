// @vitest-environment jsdom
import type { ModelSourceInfo } from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { ReadThread } from "../src/assistant/threads";
import { useChat } from "../src/assistant/use-chat";
import { coreJson } from "../src/core-fetch";

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const sources = [
  { id: "home", inUse: true },
  { id: "other", inUse: false },
] as ModelSourceInfo[];
const live: LiveFeed = { subscribe: () => () => {} };
const mockCoreJson = vi.mocked(coreJson);
let chat: ReturnType<typeof useChat>;
let root: Root;
let container: HTMLDivElement;

function Harness(props: { sources?: readonly ModelSourceInfo[] }) {
  chat = useChat(live, props.sources);
  return null;
}

function read(id: string, source = "other"): ReadThread {
  return {
    thread: {
      id,
      source,
      title: id,
      from: "client",
      archived: false,
      running: true,
      startedAt: new Date().toISOString(),
      lastAt: new Date().toISOString(),
    },
    request: `${id}-request`,
    exchanges: [
      {
        id: 1,
        asked: `Question in ${id}`,
        at: new Date().toISOString(),
        how: "typed",
        from: "Tablet",
        answeredIn: "cloud",
        model: null,
        reply: null,
        cutOff: false,
      },
    ],
    before: null,
  };
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mockCoreJson.mockReset();
  mockCoreJson.mockImplementation(async (path, init) => {
    if (path === "/api/assistant/ask") {
      const body = init!.json as { thread?: string };
      return { request: "new-request", thread: body.thread ?? "new" };
    }
    if (path.startsWith("/api/assistant/threads/"))
      return read(path.split("/").at(-1)!);
    return {};
  });
  container = document.createElement("div");
  root = createRoot(container);
  await act(async () => root.render(<Harness sources={sources} />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("omits a saved source that the home no longer has", async () => {
  mockCoreJson.mockResolvedValueOnce(read("a", "deleted"));
  await act(async () => chat.open("a"));
  await act(async () => {
    chat.send("Hello");
  });
  expect(mockCoreJson).toHaveBeenLastCalledWith("/api/assistant/ask", {
    method: "POST",
    json: { text: "Hello", thread: "a" },
  });
});

it("keeps a conversation's saved source while the home's sources load", async () => {
  await act(async () => root.render(<Harness />));
  await act(async () => chat.open("a"));
  await act(async () => {
    chat.send("Hello");
  });
  expect(mockCoreJson).toHaveBeenLastCalledWith("/api/assistant/ask", {
    method: "POST",
    json: { text: "Hello", thread: "a", source: "other" },
  });
});

it.each([false, true])(
  "reads one earlier page at a time and allows another read after failure=%s",
  async (fails) => {
    const latest = read("a");
    latest.exchanges[0]!.id = 3;
    latest.before = 3;
    mockCoreJson.mockResolvedValueOnce(latest);
    await act(async () => chat.open("a"));
    mockCoreJson.mockClear();

    let resolve!: (value: ReadThread) => void;
    let reject!: (error: Error) => void;
    mockCoreJson.mockReturnValueOnce(
      new Promise<ReadThread>((yes, no) => {
        resolve = yes;
        reject = no;
      }),
    );
    let result!: Promise<unknown>;
    await act(async () => {
      result = chat.loadEarlier().catch((error: unknown) => error);
      await chat.loadEarlier();
      await chat.loadEarlier();
    });
    expect(mockCoreJson).toHaveBeenCalledExactlyOnceWith(
      "/api/assistant/threads/a?before=3",
    );

    const earlier = read("a");
    earlier.exchanges[0]!.id = 2;
    earlier.before = 2;
    await act(async () => {
      if (fails) reject(new Error("Read failed"));
      else resolve(earlier);
      await result;
    });
    expect(chat.turns.map((turn) => turn.key)).toEqual(fails ? [-3] : [-2, -3]);
    mockCoreJson.mockResolvedValueOnce(read("a"));
    await act(async () => chat.loadEarlier());
    expect(mockCoreJson).toHaveBeenLastCalledWith(
      `/api/assistant/threads/a?before=${fails ? 3 : 2}`,
    );
    expect(chat.turns.map((turn) => turn.key)).toEqual(
      fails ? [-1, -3] : [-1, -2, -3],
    );
    expect(chat.hasEarlier).toBe(false);
  },
);

it("stops a reopened request before any live event arrives", async () => {
  await act(async () => chat.open("a"));
  await act(async () => chat.stop());
  expect(mockCoreJson).toHaveBeenLastCalledWith("/api/assistant/stop", {
    method: "POST",
    json: { request: "a-request" },
  });
});

it.each([false, true])(
  "blocks sends during a read and resumes after failure=%s",
  async (fails) => {
    await act(async () => chat.open("a"));
    let resolve!: (value: ReadThread) => void;
    let reject!: (error: Error) => void;
    const response = new Promise<ReadThread>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    mockCoreJson.mockReturnValueOnce(response);
    let opening!: Promise<void>;
    await act(async () => {
      opening = chat.open("b");
    });
    const result = opening.catch((error: unknown) => error);
    expect(chat.isOpening).toBe(true);
    await act(async () => {
      expect(chat.send("Wait")).toBe(false);
    });
    expect(chat.thread).toBe("a");
    expect(chat.turns).toHaveLength(1);
    expect(
      mockCoreJson.mock.calls.some(([path]) => path === "/api/assistant/ask"),
    ).toBe(false);
    await act(async () => {
      if (fails) reject(new Error("Read failed"));
      else resolve(read("b", "home"));
      await result;
    });
    expect(chat.isOpening).toBe(false);
    expect(chat.thread).toBe(fails ? "a" : "b");
    await act(async () => {
      expect(chat.send("Go on")).toBe(true);
    });
    expect(mockCoreJson).toHaveBeenLastCalledWith("/api/assistant/ask", {
      method: "POST",
      json: {
        text: "Go on",
        thread: fails ? "a" : "b",
        source: fails ? "other" : "home",
      },
    });
  },
);
