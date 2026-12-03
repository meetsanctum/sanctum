import {
  ActionError,
  replyTextMaxLength,
  turnLimits,
  type EarlierExchange,
  type ModelQuestion,
  type ModelTool,
  type RequestReply,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { answer, ask, json, lit, refused } from "./request-support.js";

// What none of the Assistant's sentences answer goes to the home's AI model,
// which acts through the tools every AI agent gets.

const lights = { tool: "lights", input: { place: { kind: "home" }, to: "on" } };

const deviceCommand: ModelTool = {
  name: "device_command",
  description: "Sends a command to a device.",
  input: { type: "object" },
};

describe("the Assistant with a model", () => {
  it("gives the model the home, where and when it was asked, and the request", async () => {
    const asked: ModelQuestion[] = [];
    const { calls, replies } = await ask("Make it cosy in here", {
      language: "de",
      aiTools: [deviceCommand],
      model: { answers: [answer("Wie gemütlich soll es sein?")], asked },
    });
    expect(calls.map(({ name }) => name)).toEqual([
      "home_overview",
      "entities",
    ]);
    expect(replies).toEqual([{ text: "Wie gemütlich soll es sein?" }]);
    const [question] = asked;
    expect(question?.tools).toEqual([deviceCommand]);
    const messages = question!.messages;
    expect(messages.map(({ role }) => role)).toEqual([
      "system",
      "system",
      "system",
      "user",
    ]);
    // Fixed instructions first, so a model in the home can reuse them.
    expect(messages[0]!.content).toContain('only the English word "Done."');
    // The home by names and ids, without states.
    const home = JSON.parse(messages[1]!.content.split("\n").at(-1)!);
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
    expect(messages[1]!.content).not.toContain("online");
    expect(messages[2]!.content).toBe(
      'Reply in German. It was said to the smart speaker "Office Speaker", in the room "Office" (room-office). In the home it is Thursday, 3 December, 14:05.',
    );
    expect(messages[3]).toEqual({
      role: "user",
      content: "Make it cosy in here",
    });
  });

  it("says a typed request was asked in no room", async () => {
    const asked: ModelQuestion[] = [];
    await ask("make it cosy", {
      from: "client",
      model: { answers: [answer("Which room?")], asked },
    });
    expect(asked[0]!.messages[2]!.content).toContain(
      'typed on "Kitchen Tablet", a screen in no room',
    );
  });

  it("gives the earlier exchanges as the conversation so far", async () => {
    const earlier: EarlierExchange[] = [
      {
        asked: "turn on the lights",
        at: "2026-12-03T13:04:00Z",
        tools: [
          {
            name: "home_overview",
            input: {},
            outcome: "answered",
            text: "{}",
            isError: false,
          },
          {
            name: "lights",
            input: { place: { kind: "room", id: "room-office" }, to: "on" },
            outcome: "answered",
            text: '{"lights":[]}',
            isError: false,
          },
          { name: "lights", input: {}, outcome: "unknown" },
        ],
        reply: "The Office lights are on.",
        cutOff: false,
      },
      {
        asked: "and the kitchen",
        at: "2026-12-03T13:04:30Z",
        tools: [],
        reply: null,
        cutOff: true,
      },
    ];
    const asked: ModelQuestion[] = [];
    await ask("a bit dimmer", {
      earlier,
      model: { answers: [answer("Which lights?")], asked },
    });
    expect(asked[0]!.messages.slice(3)).toEqual([
      { role: "user", content: "turn on the lights" },
      {
        role: "assistant",
        content: "",
        toolCalls: [
          {
            id: "earlier-0-0",
            name: "lights",
            input: { place: { kind: "room", id: "room-office" }, to: "on" },
          },
          { id: "earlier-0-1", name: "lights", input: {} },
        ],
      },
      { role: "tool", toolCallId: "earlier-0-0", content: '{"lights":[]}' },
      {
        role: "tool",
        toolCallId: "earlier-0-1",
        content: "No answer: a newer request came first.",
      },
      { role: "assistant", content: "The Office lights are on." },
      { role: "user", content: "and the kitchen" },
      { role: "user", content: "a bit dimmer" },
    ]);
  });

  it("calls the tools the model asks for, then gives it their answers", async () => {
    const asked: ModelQuestion[] = [];
    const { calls, replies } = await ask("make it cosy in here", {
      model: {
        answers: [
          answer("Dimming.", lights, { tool: "run", input: { key: "m" } }),
          answer("I dimmed the Office to 30 percent and made it warm white."),
        ],
        asked,
      },
    });
    expect(calls.map(({ name }) => name)).toEqual([
      "home_overview",
      "entities",
      "lights",
      "run",
    ]);
    expect(replies).toEqual([
      { text: "I dimmed the Office to 30 percent and made it warm white." },
    ]);
    expect(asked[1]!.messages.slice(-3)).toEqual([
      {
        role: "assistant",
        content: "Dimming.",
        toolCalls: [
          { id: "call-1", name: "lights", input: lights.input },
          { id: "call-2", name: "run", input: { key: "m" } },
        ],
      },
      {
        role: "tool",
        toolCallId: "call-1",
        content: JSON.stringify({ change: "c1", lights: [lit("Desk Lamp")] }),
      },
      {
        role: "tool",
        toolCallId: "call-2",
        content: JSON.stringify({
          type: "mood",
          result: { switched: 2, failed: [] },
        }),
      },
    ]);
  });

  it.each([
    ["en", "Done.", "Done."],
    ["de", "Erledigt.", "Done"],
    ["de", "Erledigt.", "erledigt!"],
  ] as const)(
    "confirms in %s with %s when the model did just what was asked",
    async (language, text, said) => {
      const { replies } = await ask("make it cosy", {
        language,
        model: { answers: [answer(lights), answer(said)] },
      });
      expect(replies).toEqual([{ text, confirmation: true }]);
    },
  );

  it("says the model's words when it did nothing, even Done", async () => {
    const { replies } = await ask("make it cosy", {
      model: { answers: [answer("Done.")] },
    });
    expect(replies).toEqual([{ text: "Done." }]);
  });

  it("makes a failed tool call a problem, but not the model's own mistake", async () => {
    const failed = await ask("make it cosy", {
      tools: { lights: () => refused({ code: "failed" }) },
      model: {
        answers: [answer(lights), answer("The lights didn't answer.")],
      },
    });
    expect(failed.replies).toEqual([
      { text: "The lights didn't answer.", problem: true },
    ]);
    const mistaken = await ask("make it cosy", {
      tools: {
        lights: (input) =>
          input.to === "on"
            ? json({ lights: [lit("Desk Lamp")] })
            : refused({ code: "invalid_input" }),
      },
      model: {
        answers: [
          answer({ tool: "lights", input: { to: 3 } }),
          answer(lights),
          answer("Done."),
        ],
      },
    });
    expect(mistaken.replies).toEqual([{ text: "Done.", confirmation: true }]);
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
        model: {
          answers: Array.from({ length: turnLimits.answers }, () =>
            answer(lights),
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

  it("says it isn't allowed when whoever asked left the home", async () => {
    const { replies } = await ask("make it cosy", {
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

  it("says a model is needed when it may not ask one", async () => {
    const { replies } = await ask("make it cosy", {
      model: { source: new ActionError("forbidden") },
    });
    expect(replies).toEqual([
      {
        text: "I heard “make it cosy”, but that needs an AI model. You can choose one in Settings, AI Models.",
        problem: true,
      },
    ]);
  });

  it("asks the model for a room the home doesn't have, and never for a known command", async () => {
    const asked: ModelQuestion[] = [];
    const { replies } = await ask("Schalte das Licht im Büro aus", {
      language: "de",
      model: { answers: [answer(lights), answer("Erledigt.")], asked },
    });
    expect(asked).toHaveLength(2);
    expect(replies).toEqual([{ text: "Erledigt.", confirmation: true }]);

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
