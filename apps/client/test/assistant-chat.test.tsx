// @vitest-environment jsdom
import type { AppInfo, RequestEvent } from "@meetsanctum/app-sdk";
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { givenUpAfterMs } from "../src/assistant/turns";
import * as shell from "../src/shell";
import { moods } from "./home-shell-fixtures";
import {
  container,
  homeData,
  mockCoreJson,
  pageTitle,
  pushLive,
  publishCoreStatus,
  remountHome,
} from "./home-shell-harness";

// The chat with the Assistant, opened from the sidebar's foot: requests go
// to the core, and what happens to them comes back over the live socket.

const assistant: AppInfo = {
  id: "sanctum.assistant",
  name: "Assistant",
  version: "0.9.0",
  icon: { glyph: "message-circle-more", color: "iris" },
  pages: ["main"],
  permissions: [],
  requests: [],
  state: "running",
  settings: null,
  provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
};

const thread = "11111111-1111-4111-8111-111111111111";
let asked: { text: string; thread?: string }[];
let stopped: string[];
let sources: { inUse: boolean }[];

beforeEach(async () => {
  asked = [];
  stopped = [];
  sources = [{ inUse: true }];
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  homeData.installed = [moods, assistant];
  const original = mockCoreJson.getMockImplementation()!;
  mockCoreJson.mockImplementation(async (path, init) => {
    switch (path) {
      case "/api/assistant/ask": {
        const body = init!.json as { text: string; thread?: string };
        asked.push(body);
        return { request: `r${asked.length}`, thread: body.thread ?? thread };
      }
      case "/api/assistant/stop":
        stopped.push((init!.json as { request: string }).request);
        return { stopped: true };
      case "/api/models":
        return { sources, apps: [], usage: {} };
      default:
        return original(path, init);
    }
  });
  await import("../src/assistant/chat");
  await remountHome();
});

const askButton = () =>
  container.querySelector<HTMLButtonElement>(
    'button[aria-label="Ask the Assistant"]',
  );

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const field = () => dialog()?.querySelector("textarea") ?? null;
const button = (label: string) =>
  dialog()?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ??
  null;

async function openChat() {
  await act(async () => {
    container
      .querySelector<HTMLButtonElement>('button[aria-label="Show the sidebar"]')
      ?.click();
  });
  await act(async () => askButton()!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function type(text: string) {
  const textarea = field()!;
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    set.call(textarea, text);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function pressReturn(shiftKey = false) {
  await act(async () => {
    field()!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", shiftKey, bubbles: true }),
    );
  });
}

async function hear(request: string, event: RequestEvent) {
  await act(async () => pushLive({ type: "request", thread, request, event }));
}

function deferFirstAsk() {
  let accept!: (answer: { request: string; thread: string }) => void;
  const answer = new Promise<{ request: string; thread: string }>((resolve) => {
    accept = resolve;
  });
  const original = mockCoreJson.getMockImplementation()!;
  mockCoreJson.mockImplementation(async (path, init) => {
    if (path === "/api/assistant/ask" && asked.length === 0) {
      asked.push(init!.json as { text: string; thread?: string });
      return answer;
    }
    return original(path, init);
  });
  return () => accept({ request: "r1", thread });
}

it("asks from the sidebar's foot, alone on a shared device, and shows what comes back", async () => {
  // A shared device has no avatar beside it.
  expect(container.querySelector('button[aria-label$="menu"]')).toBeNull();
  await openChat();
  expect(dialog()?.querySelector("h2")?.textContent).toBe("Assistant");
  expect(dialog()?.querySelector("img")).not.toBeNull();
  // With a mouse, the cursor is in the field.
  expect(document.activeElement).toBe(field());
  expect(button("Send")?.disabled).toBe(true);

  await type("Turn off the Office lights");
  await pressReturn(true);
  expect(asked).toEqual([]);
  await pressReturn();
  expect(asked).toEqual([{ text: "Turn off the Office lights" }]);
  expect(field()!.value).toBe("");
  expect(dialog()?.textContent).toContain("Working on it");

  await hear("r1", { kind: "asking", model: "Qwen3 8B" });
  expect(dialog()?.textContent).toContain("Asking Qwen3 8B");
  // Stop takes Send's place while it runs and the field is empty.
  expect(button("Send")).toBeNull();
  await act(async () => button("Stop")!.click());
  expect(stopped).toEqual(["r1"]);
  await hear("r1", { kind: "ended", why: "stopped" });
  expect(dialog()?.textContent).toContain("Stopped");

  // The next request stays in the conversation's thread.
  await type("Make it cosy");
  await act(async () => button("Send")!.click());
  expect(asked[1]).toEqual({ text: "Make it cosy", thread });
  // Send gave way to Stop, and focus went back to the field.
  expect(document.activeElement).toBe(field());
  await hear("r2", {
    kind: "reply",
    reply: { text: "I dimmed the Living Room to 30 percent." },
  });
  await hear("r2", { kind: "ended", why: "done" });
  const log = dialog()!.querySelector('[role="log"]')!;
  expect(log.textContent).toContain("I dimmed the Living Room to 30 percent.");
});

it("starts a new conversation each time it opens, and keeps a draft", async () => {
  await openChat();
  await type("One");
  await pressReturn();
  await hear("r1", { kind: "ended", why: "done" });
  await type("Not sent yet");
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
  expect(dialog()).toBeNull();

  await act(async () => askButton()!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(field()!.value).toBe("Not sent yet");
  expect(dialog()!.querySelector('[role="log"]')!.textContent).toBe("");
  await pressReturn();
  expect(asked[1]).toEqual({ text: "Not sent yet" });
});

it("says to add an AI model where there is none, and still asks", async () => {
  sources = [];
  await openChat();
  expect(dialog()?.textContent).toContain(
    "To ask the Assistant anything, add an AI model.",
  );
  const add = [...dialog()!.querySelectorAll("button")].find(
    (each) => each.textContent === "Add an AI model",
  )!;
  await type("Turn off the Office lights");
  await pressReturn();
  expect(asked).toEqual([{ text: "Turn off the Office lights" }]);
  expect(dialog()?.textContent).not.toContain("add an AI model.");
  expect(add.isConnected).toBe(false);
});

it("opens AI Models in Settings from Add an AI model", async () => {
  await import("../src/settings");
  sources = [];
  await openChat();
  await act(async () =>
    [...dialog()!.querySelectorAll("button")]
      .find((each) => each.textContent === "Add an AI model")!
      .click(),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
  expect(dialog()).toBeNull();
  expect(pageTitle()).toBe("AI Models");
});

it("offers no way in while the Assistant is off", async () => {
  homeData.installed = [moods, { ...assistant, state: "off" }];
  await remountHome();
  await act(async () => {
    container
      .querySelector<HTMLButtonElement>('button[aria-label="Show the sidebar"]')
      ?.click();
  });
  expect(askButton()).toBeNull();
});

it("says why a send didn't get through and retries without clearing a matching draft", async () => {
  await openChat();
  const original = mockCoreJson.getMockImplementation()!;
  const { CoreError } = await import("../src/core-fetch");
  mockCoreJson.mockImplementation(async (path, init) => {
    if (path === "/api/assistant/ask") throw new CoreError(429, "limited");
    return original(path, init);
  });
  await type("Hello");
  await pressReturn();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(dialog()?.textContent).toContain("Too many requests just now.");
  mockCoreJson.mockImplementation(original);
  await type(" Hello ");
  await act(async () =>
    [...dialog()!.querySelectorAll("button")]
      .find((each) => each.textContent === "Try again")!
      .click(),
  );
  expect(asked).toEqual([{ text: "Hello" }]);
  expect(field()!.value).toBe(" Hello ");
});

it("shows a follow-up question in its card, and an answer typed in the field answers it", async () => {
  await openChat();
  await type("Turn on the lamp");
  await pressReturn();
  await hear("r1", {
    kind: "reply",
    reply: {
      text: "Which lamp?",
      ask: {
        question: "Which lamp?",
        detail: "There are two lamps nearby.",
        several: false,
        options: [
          { label: "Desk Lamp", detail: "Office" },
          { label: "Floor Lamp", detail: "Living Room" },
        ],
      },
    },
  });
  await hear("r1", { kind: "ended", why: "done" });
  const log = dialog()!.querySelector('[role="log"]')!;
  expect(log.textContent).toContain("Which lamp?");
  expect(log.textContent).toContain("There are two lamps nearby.");
  const card = log.querySelector('[role="group"]')!;
  expect(
    [...card.querySelectorAll("button")].map((item) => item.textContent),
  ).toEqual(["Desk LampOffice", "Floor LampLiving Room"]);
  expect(document.activeElement).toBe(field());
  await type("Desk Lamp");
  await pressReturn();
  expect(asked[1]).toEqual({ text: "Desk Lamp", thread });
  // Answered: nothing is left to press.
  expect(card.querySelectorAll("button")).toHaveLength(0);
});

it("waits for the first thread before sending a correction", async () => {
  const accept = deferFirstAsk();
  await openChat();
  await type("Turn on the lamp");
  await pressReturn();
  await type("The Desk Lamp");
  await pressReturn();
  expect(asked).toEqual([{ text: "Turn on the lamp" }]);

  // The correction's events can beat its acceptance response.
  const original = mockCoreJson.getMockImplementation()!;
  mockCoreJson.mockImplementation(async (path, init) => {
    if (path === "/api/assistant/ask") {
      pushLive({
        type: "request",
        thread,
        request: "r2",
        event: { kind: "reply", reply: { text: "The Desk Lamp is on." } },
      });
      pushLive({
        type: "request",
        thread,
        request: "r2",
        event: { kind: "ended", why: "done" },
      });
    }
    return original(path, init);
  });
  await act(async () => accept());
  expect(asked).toEqual([
    { text: "Turn on the lamp" },
    { text: "The Desk Lamp", thread },
  ]);
  await hear("r1", { kind: "ended", why: "taken_over" });
  expect(dialog()?.textContent).toContain("The Desk Lamp is on.");
  expect(button("Stop")).toBeNull();
});

it("stops a request whose acceptance has not arrived", async () => {
  const accept = deferFirstAsk();
  await openChat();
  await type("Turn on the lamp");
  await pressReturn();
  await act(async () => button("Stop")!.click());
  expect(stopped).toEqual([]);
  await act(async () => accept());
  expect(stopped).toEqual(["r1"]);
});

it("sends a correction after a short wait when the first acceptance stalls", async () => {
  const accept = deferFirstAsk();
  await openChat();
  vi.useFakeTimers();
  try {
    await type("Turn on the lamp");
    await pressReturn();
    await type("The Desk Lamp");
    await pressReturn();
    await act(async () => vi.advanceTimersByTimeAsync(4_999));
    expect(asked).toEqual([{ text: "Turn on the lamp" }]);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(asked).toEqual([
      { text: "Turn on the lamp" },
      { text: "The Desk Lamp" },
    ]);
    await act(async () => accept());
    expect(asked).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

it("uses the known thread when a later acceptance stalls", async () => {
  await openChat();
  await type("One");
  await pressReturn();
  const original = mockCoreJson.getMockImplementation()!;
  mockCoreJson.mockImplementation(async (path, init) => {
    if (path === "/api/assistant/ask" && asked.length === 1) {
      asked.push(init!.json as { text: string; thread?: string });
      return new Promise(() => {});
    }
    return original(path, init);
  });
  vi.useFakeTimers();
  try {
    await type("Two");
    await pressReturn();
    await type("Three");
    await pressReturn();
    expect(asked).toHaveLength(2);
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(asked).toEqual([
      { text: "One" },
      { text: "Two", thread },
      { text: "Three", thread },
    ]);
  } finally {
    vi.useRealTimers();
  }
});

it("does not post an expired queued send when delayed timers resume", async () => {
  const accept = deferFirstAsk();
  await openChat();
  vi.useFakeTimers();
  try {
    await type("Turn on the lamp");
    await pressReturn();
    await type("The Desk Lamp");
    await pressReturn();
    // The device sleeps past both deadlines before its timers run.
    vi.setSystemTime(Date.now() + givenUpAfterMs);
    await act(async () => vi.advanceTimersByTimeAsync(givenUpAfterMs));
    expect(button("Stop")).toBeNull();
    expect(
      dialog()?.textContent?.match(/Stopped, as it took too long/g),
    ).toHaveLength(2);
    await act(async () => accept());
    expect(asked).toEqual([{ text: "Turn on the lamp" }]);
  } finally {
    vi.useRealTimers();
  }
});

it("times out requests without ended events and schedules the next deadline", async () => {
  await openChat();
  vi.useFakeTimers();
  try {
    await type("One");
    await pressReturn();
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    await type("Two");
    await pressReturn();
    await act(async () => vi.advanceTimersByTimeAsync(givenUpAfterMs - 1_001));
    expect(dialog()?.textContent).not.toContain("Stopped, as it took too long");
    expect(button("Stop")).not.toBeNull();

    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(dialog()?.textContent).toContain("Stopped, as it took too long");
    expect(button("Stop")).not.toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(
      dialog()?.textContent?.match(/Stopped, as it took too long/g),
    ).toHaveLength(2);
    expect(button("Stop")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("opens from the desktop shortcut and updates its availability and subscription", async () => {
  let ask = () => {};
  const unsubscribe = vi.fn();
  const nativeWindow = {
    setControls: vi.fn(async () => {}),
    setSidebar: vi.fn(async () => {}),
    drawn: vi.fn(async () => {}),
    onToggleSidebar: () => () => {},
    setAssistant: vi.fn(async () => {}),
    onAskAssistant: vi.fn((listener: () => void) => {
      ask = listener;
      return unsubscribe;
    }),
  };
  const spy = vi.spyOn(shell, "getShell").mockReturnValue({
    ...shell.getShell(),
    window: nativeWindow,
  });
  try {
    await remountHome();
    expect(nativeWindow.onAskAssistant).toHaveBeenCalledTimes(1);
    expect(nativeWindow.setAssistant).toHaveBeenLastCalledWith(true);
    await act(async () => ask());
    expect(dialog()?.querySelector("h2")?.textContent).toBe("Assistant");

    await act(async () => publishCoreStatus({ state: "offline" }));
    expect(nativeWindow.setAssistant).toHaveBeenLastCalledWith(false);
    await remountHome();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(nativeWindow.setAssistant).toHaveBeenLastCalledWith(true);

    homeData.installed = [moods, { ...assistant, state: "off" }];
    await remountHome();
    expect(unsubscribe).toHaveBeenCalledTimes(2);
    expect(nativeWindow.setAssistant).toHaveBeenLastCalledWith(false);
  } finally {
    spy.mockRestore();
  }
});
