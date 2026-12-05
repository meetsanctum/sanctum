// @vitest-environment jsdom
import type { AppInfo, RequestEvent } from "@meetsanctum/app-sdk";
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { moods } from "./home-shell-fixtures";
import {
  container,
  homeData,
  mockCoreJson,
  pageTitle,
  pushLive,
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

it("says why a send didn't get through, with Try again", async () => {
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
  expect(dialog()?.textContent).toContain(
    "Too many requests just now.",
  );
  mockCoreJson.mockImplementation(original);
  await act(async () =>
    [...dialog()!.querySelectorAll("button")]
      .find((each) => each.textContent === "Try again")!
      .click(),
  );
  expect(asked).toEqual([{ text: "Hello" }]);
});
