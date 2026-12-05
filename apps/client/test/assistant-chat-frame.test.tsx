// @vitest-environment jsdom
import type { AppInfo, ModelSourceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import type { ReadThread, ThreadPage } from "../src/assistant/threads";
import { device, light } from "./device-tiles-fixtures";
import { moods } from "./home-shell-fixtures";
import {
  container,
  homeData,
  mockCoreJson,
  remountHome,
} from "./home-shell-harness";

// The chat's frame: Conversations beside it, the model line under its field
// and the examples of a new conversation.

const assistant: AppInfo = {
  id: "sanctum.assistant",
  name: "Assistant",
  version: "0.14.0",
  icon: { glyph: "message-circle-more", color: "iris" },
  pages: ["main"],
  permissions: [],
  requests: [],
  state: "running",
  settings: null,
  provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
};

const officeMac: ModelSourceInfo = {
  id: "office-mac",
  kind: "computer",
  model: "qwen3:8b",
  modelName: "Qwen3 8B",
  computer: "Office Mac",
  inUse: true,
  tokens: { today: 0, month: 0 },
};

const openRouter: ModelSourceInfo = {
  id: "openrouter",
  kind: "openrouter",
  model: "anthropic/claude-haiku-4.5",
  modelName: "Claude Haiku 4.5",
  keyEnd: "4f2a",
  inUse: false,
  tokens: { today: 0, month: 0 },
};

const kept = "11111111-1111-4111-8111-111111111111";
const fresh = "22222222-2222-4222-8222-222222222222";

const keptThread: ReadThread = {
  thread: {
    id: kept,
    title: "Turn off the Kitchen lights",
    from: "client",
    startedAt: "2026-12-05T08:00:00Z",
    lastAt: "2026-12-05T08:00:00Z",
    archived: false,
    source: "openrouter",
    running: false,
  },
  exchanges: [
    {
      id: 1,
      asked: "Turn off the Kitchen lights",
      at: "2026-12-05T08:00:00Z",
      how: "typed",
      from: "Kitchen Tablet",
      answeredIn: "cloud",
      model: "Claude Haiku 4.5",
      reply: { text: "I turned off the Kitchen lights." },
      cutOff: false,
    },
  ],
  before: null,
};

let asked: { text: string; thread?: string; source?: string }[];
let archived: { thread: string; archived: boolean }[];

beforeEach(async () => {
  asked = [];
  archived = [];
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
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
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  homeData.installed = [moods, assistant];
  homeData.devices = [
    device("lamp", "Lamp", homeData.rooms[0]!.id, [light({ on: true })]),
  ];
  const original = mockCoreJson.getMockImplementation()!;
  mockCoreJson.mockImplementation(async (path, init) => {
    switch (path) {
      case "/api/assistant/ask": {
        const body = init!.json as (typeof asked)[number];
        asked.push(body);
        return { request: `r${asked.length}`, thread: body.thread ?? fresh };
      }
      case "/api/models":
        return { sources: [officeMac, openRouter], apps: [], usage: {} };
      case "/api/assistant/threads":
        return {
          threads: [keptThread.thread],
          archivedCount: 2,
          next: null,
        } satisfies ThreadPage;
      case `/api/assistant/threads/${kept}`:
        return keptThread;
      case "/api/assistant/threads/archive":
        archived.push(init!.json as (typeof archived)[number]);
        return {};
      default:
        return original(path, init);
    }
  });
  await import("../src/assistant/chat");
  await remountHome();
});

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (label: string) =>
  dialog()?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ??
  null;
const buttonSaying = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === text,
  );
const settle = () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

async function openChat() {
  await act(async () => {
    container
      .querySelector<HTMLButtonElement>('button[aria-label="Show the sidebar"]')
      ?.click();
  });
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Ask the Assistant"]',
      )!
      .click(),
  );
  await settle();
}

async function openMenu(trigger: HTMLElement) {
  await act(async () => {
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });
  await settle();
  return document.querySelector<HTMLElement>('[role="menu"]')!;
}

it("starts with examples from the home's rooms, and sends one when pressed", async () => {
  await openChat();
  const examples = dialog()!.querySelector('[aria-label="Examples"]')!;
  const said = [...examples.querySelectorAll("button")].map(
    (each) => each.textContent,
  );
  expect(said).toEqual([
    "Turn off the Kitchen lights",
    "Make it cosy in the Kitchen",
  ]);

  await act(async () => buttonSaying("Make it cosy in the Kitchen")!.click());
  expect(asked).toEqual([{ text: "Make it cosy in the Kitchen" }]);
  expect(dialog()!.querySelector('[aria-label="Examples"]')).toBeNull();
});

it("says Local or Cloud under the field and changes only this conversation's model", async () => {
  await openChat();
  const trigger = button("AI model for this conversation: Qwen3 8B")!;
  expect(trigger.parentElement!.textContent).toBe("LocalQwen3 8B");

  const menu = await openMenu(trigger);
  expect(
    [...menu.querySelectorAll('[role="menuitemradio"]')].map(
      (each) => each.textContent,
    ),
  ).toEqual([
    "Qwen3 8BLocal · Office Mac · Home's model",
    "Claude Haiku 4.5Cloud · OpenRouter",
  ]);
  await act(async () =>
    menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]')[1]!.click(),
  );
  await settle();

  expect(
    button("AI model for this conversation: Claude Haiku 4.5")!.parentElement!
      .textContent,
  ).toBe("CloudClaude Haiku 4.5");
  await act(async () =>
    buttonSaying("Turn off the Kitchen lights", dialog()!)!.click(),
  );
  expect(asked).toEqual([
    { text: "Turn off the Kitchen lights", source: "openrouter" },
  ]);
  // The home's model is still the home's.
  expect(
    mockCoreJson.mock.calls.some(
      ([path, init]) => path === "/api/models/use" || init?.method === "PUT",
    ),
  ).toBe(false);
});

it("reopens a conversation from Conversations and goes on in its thread and model", async () => {
  await openChat();
  await act(async () => button("Show conversations")!.click());
  await settle();
  const aside = dialog()!.querySelector("aside")!;
  expect(aside.textContent).toContain("Today");
  expect(aside.textContent).toContain("Archived2");

  await act(async () =>
    buttonSaying("Turn off the Kitchen lights", aside)!.click(),
  );
  await settle();
  const log = dialog()!.querySelector('[role="log"]')!;
  expect(log.textContent).toContain("I turned off the Kitchen lights.");
  expect(
    button("AI model for this conversation: Claude Haiku 4.5"),
  ).not.toBeNull();

  const field = dialog()!.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(field, "And the hall");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => button("Send")!.click());
  expect(asked).toEqual([
    { text: "And the hall", thread: kept, source: "openrouter" },
  ]);

  // The open conversation's ⋯ menu archives it.
  const menu = await openMenu(button("More for Turn off the Kitchen lights")!);
  await act(async () =>
    [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((each) => each.textContent === "Archive")!
      .click(),
  );
  expect(archived).toEqual([{ thread: kept, archived: true }]);
});
