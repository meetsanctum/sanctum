import {
  ActionError,
  modelMessageLimits,
  replyTextMaxLength,
  turnLimits,
  type EarlierExchange,
  type ModelQuestion,
  type RequestReply,
} from "@meetsanctum/app-sdk";
import { describe, expect, it, vi } from "vitest";

import { answer, ask, json, lit, refused } from "./request-support.js";

// What none of the Assistant's sentences answer goes to the home's AI model,
// which acts through the tools every AI agent gets.

const lights = {
  tool: "lights",
  input: { place: { kind: "room", id: "room-office" }, to: "on" },
};

const proposed = {
  asked: "make it cosy in the Office",
  at: "2026-12-03T13:04:00Z",
  tools: [],
  reply: "Should I turn on the lights in “Office”? Say or type “Confirm”.",
  cutOff: false,
  modelUsed: true,
  lightProposal: lights.input,
} satisfies EarlierExchange;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

describe("the Assistant with a model", () => {
  it("gives the model the home, where and when it was asked, and the request", async () => {
    const asked: ModelQuestion[] = [];
    const { calls, replies } = await ask("Make it cosy in here", {
      language: "de",
      model: { answers: [answer("Wie gemütlich soll es sein?")], asked },
    });
    expect(calls.map(({ name }) => name)).toEqual([
      "home_overview",
      "entities",
    ]);
    expect(replies).toEqual([{ text: "Wie gemütlich soll es sein?" }]);
    const messages = asked[0]!.messages;
    expect(messages.map(({ role }) => role)).toEqual([
      "system",
      "user",
      "assistant",
      "tool",
    ]);
    expect(messages[0]!.content).toContain('only the English word "Done."');
    expect(messages[0]!.content).not.toContain("Desk Lamp");
    expect(messages[1]!.content).toBe("Make it cosy in here");
    const { home, request } = JSON.parse(messages[3]!.content);
    expect(home.rooms).toEqual([
      { id: "room-office", name: "Office", floor: "floor-ground" },
      { id: "room-kitchen", name: "Kitchen", floor: "floor-ground" },
    ]);
    expect(home.devices[0]).toEqual({
      id: "device-desk",
      name: "Desk Lamp",
      room: "room-office",
      capabilities: [{ id: "light", kind: "light" }],
    });
    expect(messages[3]!.content).not.toContain("online");
    expect(request).toEqual({
      language: "German",
      from: "smart speaker",
      room: { id: "room-office", name: "Office" },
      time: "Thursday, 3 December, 14:05",
    });
  });

  it("describes the screen without sharing its name", async () => {
    const asked: ModelQuestion[] = [];
    await ask("make it cosy", {
      from: "client",
      model: { answers: [answer("Which room?")], asked },
    });
    expect(JSON.stringify(asked)).not.toContain("Kitchen Tablet");
    expect(JSON.parse(asked[0]!.messages[3]!.content).request).toMatchObject({
      from: "screen",
      room: null,
    });
  });

  it("replays model exchanges without local requests or recorded tool calls", async () => {
    const earlier: EarlierExchange[] = [
      {
        ...proposed,
        modelUsed: undefined,
        lightProposal: undefined,
        asked: "turn on the lights",
        reply: "The Office lights are on.",
      },
      {
        ...proposed,
        lightProposal: undefined,
        asked: "how warm is the Office?",
        tools: Array.from({ length: modelMessageLimits.toolCalls + 1 }, () => ({
          name: "history",
          input: {},
          outcome: "answered",
          text: "Old readings",
          isError: false,
        })),
        reply: "It's 22 degrees.",
      },
    ];
    const asked: ModelQuestion[] = [];
    await ask("and earlier?", {
      earlier,
      model: { answers: [answer("Which time?")], asked },
    });
    expect(asked[0]!.messages.slice(1, 4)).toEqual([
      { role: "user", content: "how warm is the Office?" },
      { role: "assistant", content: "It's 22 degrees." },
      { role: "user", content: "and earlier?" },
    ]);
    expect(JSON.stringify(asked)).not.toContain("Old readings");
    expect(JSON.stringify(asked)).not.toContain("turn on the lights");
  });

  it("passes each tool's arguments and waits for its result before the next call", async () => {
    const asked: ModelQuestion[] = [];
    const started = deferred<unknown>();
    const release = deferred<ReturnType<typeof json>>();
    let finishedHistory = false;
    const activity = vi.fn(() => {
      expect(finishedHistory).toBe(true);
      return json({ entries: [] });
    });
    const historyInput = {
      device: "device-desk",
      capability: "light",
      period: "hour",
    };
    const activityInput = { device: "device-desk" };
    const pending = ask("tell me what happened to the Desk Lamp", {
      tools: {
        history: async (input) => {
          started.resolve(input);
          const result = await release.promise;
          finishedHistory = true;
          return result;
        },
        activity,
      },
      model: {
        answers: [
          answer(
            { tool: "history", input: historyInput },
            { tool: "activity", input: activityInput },
          ),
          answer("The Desk Lamp was on."),
        ],
        asked,
      },
    });
    try {
      expect(await started.promise).toEqual(historyInput);
      expect(activity).not.toHaveBeenCalled();
    } finally {
      release.resolve(json({ states: [true] }));
    }
    const { calls, replies } = await pending;
    expect(calls.slice(-2)).toEqual([
      { name: "history", input: historyInput },
      { name: "activity", input: activityInput },
    ]);
    expect(asked[1]!.messages.slice(-2)).toEqual([
      { role: "tool", toolCallId: "call-0", content: '{"states":[true]}' },
      { role: "tool", toolCallId: "call-1", content: '{"entries":[]}' },
    ]);
    expect(replies).toEqual([{ text: "The Desk Lamp was on." }]);
  });

  it("keeps tool results within the message limit, with their calls", async () => {
    const asked: ModelQuestion[] = [];
    const batches = Array.from({ length: 5 }, (_, batch) =>
      answer(
        ...Array.from({ length: modelMessageLimits.toolCalls }, (_, index) => ({
          tool: "history",
          input: {},
          id: `reading-${batch}-${index}`,
        })),
      ),
    );
    await ask("look at the readings", {
      tools: { history: () => json({ states: [] }) },
      model: { answers: [...batches, answer("I checked.")], asked },
    });
    for (const question of asked) {
      expect(question.messages.length).toBeLessThanOrEqual(
        modelMessageLimits.count,
      );
      const calls = new Set(
        question.messages.flatMap((message) =>
          message.role === "assistant"
            ? (message.toolCalls ?? []).map(({ id }) => id)
            : [],
        ),
      );
      for (const message of question.messages) {
        if (message.role === "tool")
          expect(calls.delete(message.toolCallId)).toBe(true);
      }
      expect(calls.size).toBe(0);
    }
  });

  it("asks for narrower dates when the history tool returns too much data", async () => {
    const asked: ModelQuestion[] = [];
    const { replies } = await ask("look at the readings", {
      tools: {
        history: () => json({ states: "x".repeat(modelMessageLimits.content) }),
      },
      model: {
        answers: [
          answer({ tool: "history", input: {} }),
          answer("Which date?"),
        ],
        asked,
      },
    });
    expect(asked[1]!.messages.at(-1)?.content).toContain("narrower time range");
    expect(replies).toEqual([{ text: "Which date?" }]);
  });

  it("asks before changing lights and never runs other model writes", async () => {
    const { calls, replies } = await ask(proposed.asked, {
      model: { answers: [answer({ tool: "run", input: {} }, lights)] },
    });
    expect(calls.map(({ name }) => name)).toEqual([
      "home_overview",
      "entities",
    ]);
    expect(replies).toEqual([
      { text: proposed.reply, lightProposal: lights.input },
    ]);
    const unrelated = await ask("Confirm", { model: {}, earlier: [] });
    expect(unrelated.replies).toEqual([{ text: "Nothing changed." }]);
  });

  it("rejects a whole-home proposal for the speaker's room", async () => {
    const asked: ModelQuestion[] = [];
    const { calls, replies } = await ask("make it cosy in here", {
      model: {
        answers: [
          answer({
            tool: "lights",
            input: { ...lights.input, place: { kind: "home" } },
          }),
          answer(lights),
        ],
        asked,
      },
    });
    expect(asked[1]!.messages.at(-1)?.content).toContain("Use the room");
    expect(calls.map(({ name }) => name)).not.toContain("lights");
    expect(replies[0]?.lightProposal).toEqual(lights.input);
  });

  it("asks which room when 'here' comes from a screen", async () => {
    const { replies } = await ask("make it cosy in here", {
      from: "client",
      model: { answers: [answer(lights)] },
    });
    expect(replies).toEqual([
      { text: "Which room's lights? Say the room too." },
    ]);
  });

  it("keeps the lighting proposal in the room the person actually names", async () => {
    const asked: ModelQuestion[] = [];
    const { replies } = await ask(proposed.asked, {
      model: {
        answers: [
          answer({
            tool: "lights",
            input: {
              ...lights.input,
              place: { kind: "room", id: "room-kitchen" },
            },
          }),
          answer(lights),
        ],
        asked,
      },
    });
    expect(asked[1]!.messages.at(-1)?.content).toContain("Use the room");
    expect(replies[0]?.lightProposal).toEqual(lights.input);
  });

  it.each([
    ["en", "Done.", "Done."],
    ["de", "Erledigt.", "Done"],
    ["de", "Erledigt.", "erledigt!"],
  ] as const)(
    "confirms in %s with %s when the confirmed change succeeds",
    async (language, text, said) => {
      const earlier = [
        language === "en"
          ? proposed
          : {
              ...proposed,
              reply:
                "Soll ich die Lichter in “Office” einschalten? Sag oder schreib „Bestätigen“.",
            },
      ];
      const { replies } = await ask(
        language === "en" ? "Confirm" : "Bestätigen",
        {
          language,
          earlier,
          model: { answers: [answer(said)] },
        },
      );
      expect(replies).toEqual([{ text, confirmation: true }]);
    },
  );

  it("speaks a read-only reply without a success chime", async () => {
    const { replies } = await ask("tell me about the lights", {
      model: {
        answers: [
          answer({ tool: "home_overview", input: {} }),
          answer("Done."),
        ],
      },
    });
    expect(replies).toEqual([{ text: "Done." }]);
  });

  it.each([false, true])(
    "reports offline lights even if the model just says Done (partial: %s)",
    async (partial) => {
      const { replies } = await ask("Confirm", {
        earlier: [proposed],
        tools: {
          lights: () =>
            json({
              lights: [
                ...(partial ? [lit("Desk Lamp")] : []),
                lit("Floor Lamp", "offline"),
              ],
            }),
        },
        model: { answers: [answer("Done.")] },
      });
      expect(replies).toEqual([
        { text: expect.stringContaining("Floor Lamp"), problem: true },
      ]);
    },
  );

  it("marks a refused read as a problem, apart from invalid tool input", async () => {
    for (const code of ["failed", "invalid_input"] as const) {
      const { replies } = await ask("tell me about the lights", {
        tools: { history: () => refused({ code }) },
        model: {
          answers: [
            answer({ tool: "history", input: {} }),
            answer("History didn't answer."),
          ],
        },
      });
      expect(replies).toEqual([
        {
          text: "History didn't answer.",
          ...(code === "failed" ? { problem: true } : {}),
        },
      ]);
    }
  });

  it("tells the model input that isn't an object is wrong, without calling the tool", async () => {
    const asked: ModelQuestion[] = [];
    const { calls } = await ask("make it cosy", {
      model: {
        answers: [answer({ tool: "lights", input: [1] }), answer("Sorry.")],
        asked,
      },
    });
    expect(calls.map(({ name }) => name)).not.toContain("lights");
    expect(asked[1]!.messages.at(-1)).toEqual({
      role: "tool",
      toolCallId: "call-0",
      content: "The input must be a JSON object.",
    });
  });

  it("says its words on one line, without markdown, short enough to send", async () => {
    const { replies } = await ask("tell me about the lights", {
      model: {
        answers: [answer("**The Office**\n\n- is `on`", "x".repeat(5_000))],
      },
    });
    expect(replies[0]!.text.startsWith("The Office - is on")).toBe(true);
    expect(replies[0]!.text).toHaveLength(replyTextMaxLength);
  });

  it("preserves literal punctuation and operators", async () => {
    const { replies } = await ask("what is two times three?", {
      model: {
        answers: [answer("## Answer\n**2*3** equals 6. Room #4, x` and 2*3.")],
      },
    });
    expect(replies).toEqual([
      { text: "Answer 2*3 equals 6. Room #4, x` and 2*3." },
    ]);
  });

  const down: RequestReply = {
    text: "The AI model isn't answering. Simple commands still work.",
    problem: true,
  };
  const tooLong: RequestReply = {
    text: "That took too long, so I stopped.",
    problem: true,
  };

  it.each<[string, Parameters<typeof ask>[1], RequestReply]>([
    [
      "gives no answer",
      {
        model: {
          answers: [
            [
              {
                type: "end",
                stop: "unavailable",
                tokens: { read: 0, written: 0 },
              },
            ],
          ],
        },
      },
      down,
    ],
    ["answers nothing", { model: { answers: [answer("  ")] } }, down],
    [
      "writes past its tokens",
      {
        model: {
          answers: [
            [
              { type: "text", text: "The" },
              { type: "end", stop: "limit", tokens: { read: 9, written: 9 } },
            ],
          ],
        },
      },
      tooLong,
    ],
    [
      "is refused more answers",
      { model: { answers: [new ActionError("limited")] } },
      tooLong,
    ],
    [
      "keeps calling tools",
      {
        tools: { history: () => json({ states: [] }) },
        model: {
          answers: Array.from({ length: turnLimits.answers }, () =>
            answer({ tool: "history", input: {} }),
          ),
        },
      },
      tooLong,
    ],
  ])("says so when the model %s", async (_case, options, reply) => {
    expect((await ask("make it cosy", options)).replies).toEqual([reply]);
  });

  it("doesn't answer when the turn ended", async () => {
    const { replies } = await ask("make it cosy", {
      model: { answers: [new ActionError("turn_ended")] },
    });
    expect(replies).toEqual([]);
  });

  it("skips the model source lookup when access is off", async () => {
    const { replies } = await ask("tell me about the lights", {
      model: {
        allowed: false,
        source: new Error("The source must not be read"),
      },
    });
    expect(replies).toEqual([
      {
        text: "AI model access is off for the Assistant. Simple commands still work.",
        problem: true,
      },
    ]);
  });

  it("says it isn't allowed when whoever asked left the home", async () => {
    const { replies } = await ask("Confirm", {
      earlier: [proposed],
      tools: {
        lights: () => {
          throw new ActionError("forbidden");
        },
      },
      model: { answers: [answer(lights)] },
    });
    expect(replies).toEqual([
      { text: "I'm not allowed to do that.", problem: true },
    ]);
  });

  it("cancels a streaming answer and discards its buffered call when interrupted", async () => {
    const controller = new AbortController();
    const waiting = deferred<void>();
    const release = deferred<void>();
    const cancel = vi.fn(async () => {
      release.resolve();
    });
    const pending = ask("tell me about the lights", {
      signal: controller.signal,
      model: {
        answers: [
          {
            async *[Symbol.asyncIterator]() {
              yield { type: "tool", id: "read", name: "history", input: {} };
              waiting.resolve();
              await release.promise;
              yield {
                type: "end",
                stop: "tool",
                tokens: { read: 1, written: 1 },
              };
            },
            cancel,
            text: async () => "",
          },
        ],
      },
    });
    await waiting.promise;
    controller.abort();
    try {
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      release.resolve();
    }
    const { calls, replies } = await pending;
    expect(calls.map(({ name }) => name)).not.toContain("history");
    expect(replies).toEqual([]);
  });

  it("asks the model for a room the home doesn't have, and never for a known command", async () => {
    const asked: ModelQuestion[] = [];
    const { replies } = await ask("Schalte das Licht im Büro aus", {
      language: "de",
      model: { answers: [answer("Meinst du das Office?")], asked },
    });
    expect(asked).toHaveLength(1);
    expect(replies).toEqual([{ text: "Meinst du das Office?" }]);

    const known: ModelQuestion[] = [];
    const command = await ask("turn off the lights", {
      model: { answers: [], asked: known },
    });
    expect(known).toEqual([]);
    expect(command.replies).toEqual([
      expect.objectContaining({ confirmation: true }),
    ]);
  });

  it("still says it can't set timers", async () => {
    expect(
      (await ask("set a timer for five minutes", { model: { answers: [] } }))
        .replies,
    ).toEqual([{ text: "I can't set timers yet." }]);
  });
});
