import type { ModelQuestion } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { exchanges } from "../src/schema.js";
import {
  answer,
  ask,
  chosenModel,
  json,
  lit,
  startAssistant,
  testNow,
  testThread,
  type StartedAssistant,
} from "./request-support.js";

// The Assistant keeps the household's conversations in its own database:
// each request an exchange of its thread, with the tools it called, its
// reply and whether its model was in the home or online, which the next
// request in the thread reads.

const dayMs = 24 * 60 * 60_000;
const online = { ...chosenModel, name: "OpenRouter", inHome: false };
const otherThread = "00000000-0000-4000-8000-000000000002";
const lightsOn = {
  tool: "lights",
  input: { place: { kind: "room", id: "room-office" }, to: "on" },
};

async function run(
  assistant: StartedAssistant,
  id: string,
  input: Record<string, unknown> = {},
) {
  const action = assistant.app.actions.find((each) => each.id === id)!;
  return action.run(assistant.ctx, action.input.parse(input)) as Promise<
    Record<string, unknown>
  >;
}

const rows = (assistant: StartedAssistant) =>
  assistant.db.select().from(exchanges).orderBy(exchanges.id);

describe("the Assistant's threads", () => {
  it("keeps each exchange, and gives the next request in its thread what came before", async () => {
    const assistant = await startAssistant();
    await ask("turn on the office lights", {
      assistant,
      from: "client",
    });
    const asked: ModelQuestion[] = [];
    await ask("and make them warmer", {
      assistant,
      from: "client",
      model: { answers: [answer(lightsOn), answer("Done.")], asked },
    });
    const [first, second] = await rows(assistant);
    expect(first).toMatchObject({
      asked: "turn on the office lights",
      how: "typed",
      fromName: "Kitchen Tablet",
      answeredIn: "local",
      model: null,
      reply: { text: "Office lights are on.", confirmation: true },
      cutOff: false,
    });
    expect(first!.tools.map(({ name }) => name)).toEqual([
      "home_overview",
      "lights",
    ]);
    expect(second).toMatchObject({ model: "Qwen3 8B", answeredIn: "local" });
    // Only the reply's words are kept of what the model said.
    expect(second!.reply).toEqual({ text: "Done.", confirmation: true });

    const messages = asked[0]!.messages;
    expect(messages).toContainEqual({
      role: "user",
      content: "turn on the office lights",
      answeredIn: "local",
    });
    expect(messages).toContainEqual({
      role: "assistant",
      content: "Office lights are on.",
      answeredIn: "local",
    });
    expect(messages.at(-1)).toEqual({
      role: "user",
      content: "and make them warmer",
    });
  });

  it("gives a model online only what was answered online", async () => {
    const assistant = await startAssistant();
    await ask("hello", {
      assistant,
      from: "client",
      model: { answers: [answer("Hello in the home.")] },
    });
    await ask("hello again", {
      assistant,
      from: "client",
      model: { source: online, answers: [answer("Hello online.")] },
    });
    const asked: ModelQuestion[] = [];
    await ask("and once more", {
      assistant,
      from: "client",
      model: { source: online, answers: [answer("Once more.")], asked },
    });
    const earlier = asked[0]!.messages.filter(
      (message) => message.answeredIn !== undefined,
    );
    const said = earlier.flatMap((message) =>
      message.role === "tool" || message.content === ""
        ? []
        : [message.content],
    );
    expect(said).toEqual(["hello again", "Hello online."]);
    expect(earlier.every(({ answeredIn }) => answeredIn === "cloud")).toBe(
      true,
    );

    // Back in the home, the model gets all of it.
    const inHome: ModelQuestion[] = [];
    await ask("thanks", {
      assistant,
      from: "client",
      model: { answers: [answer("You're welcome.")], asked: inHome },
    });
    expect(
      inHome[0]!.messages.filter((message) => message.role === "user"),
    ).toHaveLength(2 + 3 + 1);
  });

  it("gives at most the six latest exchanges within 32 KB", async () => {
    const assistant = await startAssistant();
    for (let index = 0; index < 8; index += 1) {
      await ask(`question ${index}`, {
        assistant,
        from: "client",
        model: { answers: [answer(`answer ${index}`)] },
      });
    }
    const asked: ModelQuestion[] = [];
    await ask("last", {
      assistant,
      from: "client",
      model: { answers: [answer("Done.")], asked },
    });
    const questions = asked[0]!.messages
      .filter((message) => message.role === "user" && message.answeredIn)
      .map(({ content }) => content);
    expect(questions).toEqual([2, 3, 4, 5, 6, 7].map((n) => `question ${n}`));
  });

  it("keeps a large answer as a stub, and a large lights answer as the states before", async () => {
    const assistant = await startAssistant();
    const before = { on: true, brightness: 40 };
    const lights = Array.from({ length: 80 }, (_, index) => ({
      ...lit(`Light ${index}`),
      before,
    }));
    await ask("set the mood", {
      assistant,
      from: "client",
      tools: {
        lights: () => json({ lights }),
        history: () => json({ entries: "x".repeat(5_000) }),
      },
      model: {
        answers: [
          answer({ tool: "history", input: {} }, { tool: "lights", input: {} }),
          answer("I dimmed them."),
        ],
      },
    });
    const [row] = await rows(assistant);
    const history = row!.tools.find(({ name }) => name === "history");
    const kept = row!.tools.find(({ name }) => name === "lights");
    expect(history).toEqual({
      name: "history",
      input: {},
      outcome: "too_long",
      isError: false,
    });
    expect(kept).toMatchObject({ name: "lights", outcome: "answered" });
    const states = JSON.parse((kept as { text: string }).text) as {
      lights: { name: string; before: unknown }[];
    };
    expect(states.lights).toHaveLength(80);
    expect(states.lights[0]).toEqual({
      device: "device-Light 0",
      capability: "light",
      name: "Light 0",
      before,
    });
  });

  it("marks an exchange a newer request took over as cut off", async () => {
    const assistant = await startAssistant();
    const controller = new AbortController();
    await ask("make it cosy", {
      assistant,
      from: "client",
      controller,
      tools: {
        lights: () => {
          controller.abort();
          return json({ lights: [lit("Desk Lamp")] });
        },
      },
      model: { answers: [answer(lightsOn)] },
    });
    const [row] = await rows(assistant);
    expect(row).toMatchObject({ cutOff: true, reply: null });
    expect(row!.tools.find(({ name }) => name === "lights")).toMatchObject({
      outcome: "answered",
    });
  });

  it("waits for the exchange it takes over, so it knows what that one did", async () => {
    const assistant = await startAssistant();
    const controller = new AbortController();
    let started!: () => void;
    const calling = new Promise<void>((done) => (started = done));
    let settle!: () => void;
    const settled = new Promise<void>((done) => (settle = done));
    const first = ask("make it cosy", {
      assistant,
      from: "client",
      controller,
      tools: {
        lights: async () => {
          started();
          await settled;
          return json({ lights: [lit("Desk Lamp")] });
        },
      },
      model: { answers: [answer(lightsOn)] },
    });
    await calling;
    const asked: ModelQuestion[] = [];
    const second = ask("no, brighter", {
      assistant,
      from: "client",
      model: { answers: [answer("Which lights?")], asked },
    });
    // The newer request takes over: the core ends the older one's turn,
    // and its call under way answers after.
    controller.abort();
    settle();
    await Promise.all([first, second]);
    const messages = asked[0]!.messages;
    expect(messages).toContainEqual({
      role: "tool",
      answeredIn: "local",
      toolCallId: expect.any(String),
      content: JSON.stringify({ lights: [lit("Desk Lamp")] }),
    });
    const [kept] = await rows(assistant);
    expect(kept).toMatchObject({ asked: "make it cosy", cutOff: true });
  });

  it("files a smart speaker's thread in Archived, and brings one back when a screen goes on in it", async () => {
    const assistant = await startAssistant();
    await ask("turn on the lights", { assistant });
    expect(await run(assistant, "assistant.threads")).toMatchObject({
      threads: [],
      archivedCount: 1,
    });
    await ask("turn off the lights in Office", {
      assistant,
      from: "client",
    });
    expect(await run(assistant, "assistant.threads")).toMatchObject({
      threads: [{ id: testThread, from: "speaker", archived: false }],
      archivedCount: 0,
    });
  });

  it("lists, reads, archives and deletes threads", async () => {
    let now = testNow;
    const assistant = await startAssistant({ now: () => now });
    await ask("turn on the office lights", {
      assistant,
      from: "client",
    });
    now += 60_000;
    await ask("turn off the office lights", {
      assistant,
      from: "client",
      thread: otherThread,
    });
    const listed = await run(assistant, "assistant.threads");
    expect(listed).toEqual({
      threads: [
        {
          id: otherThread,
          title: "turn off the office lights",
          from: "client",
          startedAt: new Date(now).toISOString(),
          lastAt: new Date(now).toISOString(),
          archived: false,
        },
        expect.objectContaining({ id: testThread }),
      ],
      archivedCount: 0,
      next: null,
    });
    expect(
      await run(assistant, "assistant.thread", { thread: testThread }),
    ).toEqual({
      thread: expect.objectContaining({ id: testThread }),
      exchanges: [
        {
          id: 1,
          asked: "turn on the office lights",
          at: new Date(testNow).toISOString(),
          how: "typed",
          from: "Kitchen Tablet",
          answeredIn: "local",
          model: null,
          reply: { text: "Office lights are on.", confirmation: true },
          cutOff: false,
        },
      ],
      before: null,
    });

    expect(
      await run(assistant, "assistant.archiveThread", {
        thread: testThread,
        archived: true,
      }),
    ).toMatchObject({ id: testThread, archived: true });
    expect(
      await run(assistant, "assistant.threads", { archived: true }),
    ).toMatchObject({ threads: [{ id: testThread }], archivedCount: 1 });

    await run(assistant, "assistant.deleteThread", { thread: otherThread });
    await expect(
      run(assistant, "assistant.thread", { thread: otherThread }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await rows(assistant)).toHaveLength(1);

    expect(await run(assistant, "assistant.deleteThreads")).toEqual({
      deleted: 1,
    });
    expect(await rows(assistant)).toEqual([]);
  });

  it("lists a page at a time, going on from the last one given", async () => {
    let now = testNow;
    const assistant = await startAssistant({ now: () => now });
    const ids = Array.from(
      { length: 52 },
      (_, index) =>
        `00000000-0000-4000-8000-${String(index + 10).padStart(12, "0")}`,
    );
    for (const thread of ids) {
      now += 1_000;
      await ask("turn on the office lights", {
        assistant,
        from: "client",
        thread,
      });
    }
    const first = await run(assistant, "assistant.threads");
    const page = first.threads as { id: string }[];
    expect(page).toHaveLength(50);
    expect(page[0]!.id).toBe(ids.at(-1));
    const rest = await run(assistant, "assistant.threads", {
      after: first.next,
    });
    expect((rest.threads as { id: string }[]).map(({ id }) => id)).toEqual([
      ids[1],
      ids[0],
    ]);
    expect(rest.next).toBeNull();
  });

  it("archives threads after their days without use, and deletes them from Archived later", async () => {
    let now = testNow;
    const settings: Record<string, string> = {};
    const first = await startAssistant({ now: () => now, settings });
    await ask("turn on the office lights", {
      assistant: first,
      from: "client",
    });
    // The Assistant tidies as it starts, and once a day after.
    const restart = async () => {
      await first.app.stop!(first.ctx, { reason: "off" });
      await first.app.start!(first.ctx, { reason: "started" });
    };

    now += 31 * dayMs;
    await restart();
    expect(await run(first, "assistant.threads")).toMatchObject({
      threads: [],
      archivedCount: 1,
    });

    now += 29 * dayMs;
    await restart();
    expect(
      await run(first, "assistant.threads", { archived: true }),
    ).toMatchObject({ archivedCount: 1 });

    now += 2 * dayMs;
    await restart();
    expect(await run(first, "assistant.threads", { archived: true })).toEqual({
      threads: [],
      archivedCount: 0,
      next: null,
    });

    // Kept for good when both say never.
    settings.archiveAfter = "never";
    settings.deleteAfter = "never";
    await ask("turn on the office lights", {
      assistant: first,
      from: "client",
    });
    await ask("turn on the lights", { assistant: first, thread: otherThread });
    now += 400 * dayMs;
    await restart();
    expect(await run(first, "assistant.threads")).toMatchObject({
      threads: [{ id: testThread }],
      archivedCount: 1,
    });
  });
});
