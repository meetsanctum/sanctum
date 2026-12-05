// @vitest-environment jsdom
import type {
  AppInfo,
  RequestEvent,
  RequestStep,
  RequestAsk,
} from "@meetsanctum/app-sdk";
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { untranslatedEntries } from "@meetsanctum/app-sdk/words";

import { summarize } from "../src/assistant/actions-summary";
import { actionsWords } from "../src/assistant/actions-words";
import { picked } from "../src/assistant/ask-card";
import { moods } from "./home-shell-fixtures";
import {
  container,
  homeData,
  mockCoreJson,
  pushLive,
  remountHome,
} from "./home-shell-harness";

// What the Assistant did, above its reply in the chat, and the card it asks
// back with.

const assistant: AppInfo = {
  id: "sanctum.assistant",
  name: "Assistant",
  version: "0.13.0",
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

beforeEach(async () => {
  asked = [];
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
      case "/api/models":
        return { sources: [{ inUse: true }], apps: [], usage: {} };
      default:
        return original(path, init);
    }
  });
  await import("../src/assistant/chat");
  await remountHome();
});

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const log = () => dialog()!.querySelector<HTMLElement>('[role="log"]')!;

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
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function send(text: string) {
  const textarea = dialog()!.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(textarea, text);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });
}

async function hear(request: string, event: RequestEvent) {
  await act(async () => pushLive({ type: "request", thread, request, event }));
}

/** The line above a reply, by its words. */
const summaryLine = () =>
  log().querySelector<HTMLButtonElement>("button[aria-expanded]");

const turnedOff: RequestStep = {
  kind: "action",
  does: "change",
  state: "done",
  text: "Turned off the Kitchen lights",
  icon: { kind: "category", category: "lights" },
  devices: [
    { name: "Kitchen Ceiling", before: "on", after: "off" },
    { name: "Kitchen Spots", before: "on", after: "off" },
  ],
};

it("lists what it does while it works, then sums it up above the reply", async () => {
  await openChat();
  await send("Make it cosy in the Kitchen");
  await hear("r1", { kind: "asking", model: "Qwen3 8B" });
  await hear("r1", {
    kind: "steps",
    steps: [{ kind: "thinking", state: "running" }],
  });
  // Working on it, open, with Thinking and its seconds as they go.
  expect(summaryLine()?.textContent).toBe("Working on it");
  expect(summaryLine()?.getAttribute("aria-expanded")).toBe("true");
  expect(log().textContent).toContain("Thinking1 second");

  await hear("r1", {
    kind: "steps",
    steps: [
      { kind: "thinking", state: "done", seconds: 2 },
      { ...turnedOff, state: "running", devices: undefined },
    ],
  });
  expect(log().textContent).toContain("Thinking2 seconds");
  expect(log().textContent).toContain("Turned off the Kitchen lights");

  await hear("r1", {
    kind: "reply",
    reply: {
      text: "I dimmed the Kitchen.",
      steps: [{ kind: "thinking", state: "done", seconds: 2 }, turnedOff],
    },
  });
  await hear("r1", { kind: "ended", why: "done" });
  // Each changed device counts once; it closes once it's answered, and the
  // answer comes last.
  expect(summaryLine()?.textContent).toBe("Changed 2 things");
  expect(summaryLine()?.getAttribute("aria-expanded")).toBe("false");
  const reply = [...log().querySelectorAll("p")].at(-1)!;
  expect(reply.textContent).toBe("I dimmed the Kitchen.");

  // Opened, then the entry opened to each device before and after.
  await act(async () => summaryLine()!.click());
  const entry = [...log().querySelectorAll("li button")].find((button) =>
    button.textContent?.includes("Turned off the Kitchen lights"),
  ) as HTMLButtonElement;
  const details = document.getElementById(
    entry.getAttribute("aria-controls")!,
  )!;
  expect(entry.getAttribute("aria-expanded")).toBe("false");
  expect(details.hidden).toBe(true);
  await act(async () => entry.click());
  expect(entry.getAttribute("aria-expanded")).toBe("true");
  expect(details.hidden).toBe(false);
  expect(log().textContent).toContain("Kitchen Ceiling: on → off");
  expect(log().textContent).toContain("Kitchen Spots: on → off");
});

it("marks a fast command, and keeps what failed open", async () => {
  await openChat();
  await send("Turn off downstairs");
  await hear("r1", {
    kind: "reply",
    reply: {
      text: "Everything downstairs is off except Hall Light.",
      problem: true,
      steps: [
        turnedOff,
        {
          kind: "action",
          does: "change",
          state: "failed",
          text: "Turned off the Hall lights",
          icon: { kind: "category", category: "lights" },
          devices: [
            { name: "Hall Light", after: "didn't answer", failed: true },
          ],
        },
      ],
    },
  });
  await hear("r1", { kind: "ended", why: "done" });
  expect(summaryLine()?.textContent).toBe(
    "Changed 2 things·Fast·1 didn't work",
  );
  expect(summaryLine()?.getAttribute("aria-expanded")).toBe("true");
  const failed = [
    ...log().querySelectorAll<HTMLButtonElement>("li button"),
  ].find((button) =>
    button.textContent?.includes("Turned off the Hall lights"),
  )!;
  expect(failed.getAttribute("aria-expanded")).toBe("true");
  expect(
    document.getElementById(failed.getAttribute("aria-controls")!)!.hidden,
  ).toBe(false);
  expect(log().textContent).toContain("Hall Light: didn't answer");
  expect(log().textContent).toContain("Done at once, without the AI model");
  expect(log().querySelector('[aria-label="Didn\'t work"]')).not.toBeNull();
});

it("keeps thinking and opened device entries when earlier steps disappear", async () => {
  await openChat();
  await send("Turn off the lights");
  await hear("r1", { kind: "asking", model: "Qwen3 8B" });
  const first: RequestStep = {
    id: 0,
    kind: "thinking",
    state: "done",
    seconds: 2,
  };
  const checked: RequestStep = {
    id: 1,
    kind: "action",
    does: "check",
    state: "done",
    text: "Checked Moods",
  };
  const thinking: RequestStep = { id: 2, kind: "thinking", state: "running" };
  await hear("r1", { kind: "steps", steps: [first, checked, thinking] });
  const thinkingEntry = [...log().querySelectorAll("li")].find(
    (entry) => entry.textContent === "Thinking1 second",
  )!;

  const kitchen = { ...turnedOff, id: 3 };
  const hall = { ...turnedOff, id: 4, text: "Turned off the Hall lights" };
  const entryButton = (text: string) =>
    [...log().querySelectorAll<HTMLButtonElement>("li button")].find(
      (button) => button.textContent === text,
    )!;
  await hear("r1", {
    kind: "steps",
    steps: [first, thinking, kitchen, hall],
  });
  expect(thinkingEntry.isConnected).toBe(true);
  const opened = entryButton(kitchen.text);
  await act(async () => opened.click());
  expect(opened.getAttribute("aria-expanded")).toBe("true");

  // A completed thought is also removed when the list reaches its limit.
  await hear("r1", { kind: "steps", steps: [thinking, kitchen, hall] });
  expect(thinkingEntry.isConnected).toBe(true);
  expect(entryButton(kitchen.text)).toBe(opened);
  expect(opened.getAttribute("aria-expanded")).toBe("true");
  expect(entryButton(hall.text).getAttribute("aria-expanded")).toBe("false");
  expect(
    document.getElementById(opened.getAttribute("aria-controls")!)!.hidden,
  ).toBe(false);
});

it("shows no line for an answer that did nothing, and one look by its words", async () => {
  await openChat();
  await send("What's a lumen?");
  await hear("r1", {
    kind: "reply",
    reply: {
      text: "A measure of light.",
      steps: [{ kind: "thinking", state: "done", seconds: 1 }],
    },
  });
  await hear("r1", { kind: "ended", why: "done" });
  expect(summaryLine()).toBeNull();

  await send("Which moods are there?");
  await hear("r2", {
    kind: "reply",
    reply: {
      text: "Evening and Dinner.",
      steps: [
        { kind: "thinking", state: "done", seconds: 1 },
        {
          kind: "action",
          does: "check",
          state: "done",
          text: "Checked Moods",
          icon: { kind: "app", app: "sanctum.moods" },
        },
      ],
    },
  });
  await hear("r2", { kind: "ended", why: "done" });
  expect(summaryLine()?.textContent).toBe("Checked Moods");
});

it("answers a question back with a press, and shows the pick ticked", async () => {
  await openChat();
  await send("Turn on the lamp");
  await hear("r1", {
    kind: "reply",
    reply: {
      text: "Which lamp?",
      ask: {
        question: "Which lamp?",
        several: false,
        options: [
          { label: "Desk Lamp", detail: "Office" },
          { label: "Floor Lamp", detail: "Living Room" },
        ],
      },
    },
  });
  await hear("r1", { kind: "ended", why: "done" });
  const card = log().querySelector<HTMLElement>('[role="group"]')!;
  expect(card.getAttribute("aria-labelledby")).toBeTruthy();
  const [desk] = card.querySelectorAll("button");
  await act(async () => desk!.click());
  expect(asked[1]).toEqual({ text: "Desk Lamp (Office)", thread });
  expect(card.querySelectorAll("button")).toHaveLength(0);
  expect(card.querySelectorAll("svg")).toHaveLength(1);
});

it("takes several answers with Done, which waits for a tick", async () => {
  await openChat();
  await send("Turn everything off");
  await hear("r1", {
    kind: "reply",
    reply: {
      text: "Which rooms should stay on?",
      ask: {
        question: "Which rooms should stay on?",
        several: true,
        options: [{ label: "Kitchen" }, { label: "Hall" }, { label: "Office" }],
      },
    },
  });
  await hear("r1", { kind: "ended", why: "done" });
  const card = log().querySelector<HTMLElement>('[role="group"]')!;
  const boxes = [...card.querySelectorAll('[role="checkbox"]')];
  const done = [...card.querySelectorAll("button")].at(-1)!;
  expect(done.textContent).toBe("Done");
  expect(done.disabled).toBe(true);
  await act(async () => (boxes[2] as HTMLButtonElement).click());
  await act(async () => (boxes[0] as HTMLButtonElement).click());
  expect(boxes[0]!.getAttribute("aria-checked")).toBe("true");
  await act(async () => done.click());
  expect(asked[1]).toEqual({ text: "Kitchen and Office", thread });
});

it("sends the detail that distinguishes choices with the same label", async () => {
  await openChat();
  await send("Start Evening");
  await hear("r1", {
    kind: "reply",
    reply: {
      text: "Which Evening?",
      ask: {
        question: "Which Evening?",
        several: false,
        options: [
          { label: "Evening", detail: "Office" },
          { label: "Evening", detail: "Kitchen" },
        ],
      },
    },
  });
  await hear("r1", { kind: "ended", why: "done" });
  const card = log().querySelector<HTMLElement>('[role="group"]')!;
  await act(async () => card.querySelectorAll("button")[1]!.click());
  expect(asked[1]).toEqual({ text: "Evening (Kitchen)", thread });
  expect(card.querySelectorAll("svg")).toHaveLength(1);
  expect(card.querySelector("svg")!.parentElement!.textContent).toBe(
    "EveningKitchen",
  );
});

it.each([
  {
    options: [{ label: "Hall" }, { label: "Main Hall" }],
    index: 1,
    text: "Main Hall",
  },
  {
    options: [
      { label: "Hall and Office" },
      { label: "Hall" },
      { label: "Office" },
    ],
    index: 0,
    text: "Hall and Office",
  },
])(
  "keeps only the submitted choice ticked for $text",
  async ({ options, index, text }) => {
    await openChat();
    await send("Turn everything off");
    await hear("r1", {
      kind: "reply",
      reply: {
        text: "Which rooms?",
        ask: {
          question: "Which rooms?",
          several: true,
          options,
        },
      },
    });
    await hear("r1", { kind: "ended", why: "done" });
    const card = log().querySelector<HTMLElement>('[role="group"]')!;
    await act(async () =>
      card
        .querySelectorAll<HTMLButtonElement>('[role="checkbox"]')
        [index]!.click(),
    );
    await act(async () => [...card.querySelectorAll("button")].at(-1)!.click());
    expect(asked[1]).toEqual({ text, thread });
    expect(card.querySelectorAll("svg")).toHaveLength(1);
    expect(card.querySelector("svg")!.parentElement!.textContent).toBe(text);
  },
);

it.each([true, undefined] as const)(
  "counts a partly failed mood's success when changed is %s",
  (changed) => {
    expect(
      summarize([
        {
          kind: "action",
          does: "change",
          state: "failed",
          text: "Started the Evening mood",
          ...(changed ? { changed } : {}),
          devices: [
            { name: "Hall Light", after: "didn't answer", failed: true },
          ],
        },
      ]),
    ).toMatchObject({ changed: changed ? 1 : 0, failed: 1 });
  },
);

it("counts devices changed, what failed, and each icon once", () => {
  expect(
    summarize([
      turnedOff,
      turnedOff,
      {
        kind: "action",
        does: "change",
        state: "done",
        text: "Started the Evening mood",
        icon: { kind: "app", app: "sanctum.moods" },
      },
      {
        kind: "action",
        does: "check",
        state: "done",
        text: "Checked Moods",
      },
      {
        kind: "action",
        does: "change",
        state: "failed",
        text: "Made an announcement",
      },
    ]),
  ).toMatchObject({
    changed: 5,
    checked: [],
    failed: 1,
    icons: [
      { kind: "category", category: "lights" },
      { kind: "app", app: "sanctum.moods" },
    ],
  });
});

it("reads which answers an answer picked", () => {
  const ask = {
    question: "Which rooms?",
    several: true,
    options: [{ label: "Kitchen" }, { label: "Hall" }, { label: "Office" }],
  };
  expect([...picked(ask, "Kitchen and Office")]).toEqual([0, 2]);
  expect([...picked({ ...ask, several: false }, "hall")]).toEqual([1]);
  expect([...picked({ ...ask, several: false }, "the hall")]).toEqual([]);
});

it("matches whole choices in typed lists, in either language", () => {
  const ask: RequestAsk = {
    question: "Which rooms?",
    several: true,
    options: [{ label: "Hall" }, { label: "Main Hall" }, { label: "Office" }],
  };
  expect([...picked(ask, "Main Hall")]).toEqual([1]);
  expect([...picked(ask, "Main Hall and Office")]).toEqual([1, 2]);
  expect([...picked(ask, "Main Hall und Office", "de")]).toEqual([1, 2]);
  expect([...picked(ask, "Hallway")]).toEqual([]);
  const moods: RequestAsk = {
    ...ask,
    several: false,
    options: [
      { label: "Evening", detail: "Office" },
      { label: "Evening", detail: "Kitchen" },
    ],
  };
  expect([...picked(moods, "Evening (Kitchen)")]).toEqual([1]);
  expect([...picked(moods, "Evening")]).toEqual([]);
  const separators = {
    ...ask,
    options: [{ label: "Hall and Office" }, { label: "Kitchen" }],
  };
  expect([...picked(separators, "Hall and Office and Kitchen")]).toEqual([
    0, 1,
  ]);
});

it("words all of it in German", () => {
  expect(untranslatedEntries(actionsWords.en, actionsWords.de)).toEqual([]);
});
