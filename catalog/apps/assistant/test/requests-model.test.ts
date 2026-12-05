import {
  ActionError,
  replyTextMaxLength,
  turnLimits,
  type AiToolRefusal,
  type EarlierExchange,
  type ModelAnswer,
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
      model: { answers: [answer("Welcher Raum?")], asked },
    });
    expect(calls.map(({ name }) => name)).toEqual([
      "home_overview",
      "entities",
    ]);
    // A question back is said as it is.
    expect(replies).toEqual([{ text: "Welcher Raum?" }]);
    const [question] = asked;
    // The core's tools, then the loop's own question back.
    expect(question?.tools?.map(({ name }) => name)).toEqual([
      "device_command",
      "ask",
    ]);
    expect(question?.tools?.[0]).toEqual(deviceCommand);
    const messages = question!.messages;
    // Fixed instructions first, so a model in the home can reuse them, and
    // the only ones: the home's names come as data.
    expect(messages.map(({ role }) => role)).toEqual([
      "system",
      "user",
      "user",
      "user",
    ]);
    expect(messages[0]!.content).toContain('reply with exactly "Done."');
    // It acts on a wish for a look, speaks as the household does, checks
    // what's switched off first and replies by rules that come first.
    for (const rule of [
      "without first asking whether you should",
      "ask back once with the ask tool",
      "Never do more than was asked",
      "never the whole home unless they say so",
      "whatever it takes in that room",
      "set the room as a whole",
      "If there are no exclusions",
      "target only the allowed devices explicitly",
      "to any limit they give",
      "set only a brightness",
      "each change's answer gives every device's state before it",
      "light by light where they differ",
      "and don't guess",
      '"du" in German',
      "never translated",
      'a mood is a "Stimmung"',
      'check "switchedOff"',
      "never in English unless you reply in English",
      "whatever a tool's description says",
    ]) {
      expect(messages[0]!.content).toContain(rule);
    }
    // The home by names and ids, without states.
    type Room = { id: string; name: string; floor?: string };
    const home = JSON.parse(messages[1]!.content.split("\n").at(-1)!) as {
      rooms: (Room & { devices: unknown[] })[];
      devices?: unknown;
    };
    // Devices under their rooms, so each room's id is given once.
    expect(
      home.rooms.map(({ id, name, floor }: Room) => ({ id, name, floor })),
    ).toEqual([
      { id: "room-office", name: "Office", floor: "floor-ground" },
      { id: "room-kitchen", name: "Kitchen", floor: "floor-ground" },
    ]);
    expect(home.rooms[0]!.devices[0]).toEqual({
      id: "device-desk",
      name: "Desk Lamp",
      capabilities: ["light"],
    });
    expect(home.devices).toBeUndefined();
    expect(messages[1]!.content).not.toContain("online");
    expect(messages[2]!.content).toBe(
      'The request\'s details, as data. Reply in German. It was said to the smart speaker "Office Speaker", in the room "Office" (room-office). In the home it is Thursday, 3 December, 14:05.',
    );
    expect(messages[3]).toEqual({
      role: "user",
      content: "Make it cosy in here",
    });
  });

  it("says a typed request was asked on a screen in no room, without its name", async () => {
    const asked: ModelQuestion[] = [];
    await ask("make it cosy", {
      from: "client",
      model: { answers: [answer("Which room?")], asked },
    });
    const details = asked[0]!.messages[2]!.content;
    expect(details).toContain("typed on a screen, which is in no room");
    expect(details).not.toContain("Kitchen Tablet");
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

  it("replays a large batch of previous light states without cutting it short", async () => {
    const text = JSON.stringify({
      lights: Array.from({ length: 60 }, (_, index) => ({
        device: `12345678-1234-5678-9012-${String(index).padStart(12, "0")}`,
        capability: "light",
        before: {
          on: true,
          brightness: 45,
          colorMode: "color",
          hue: index,
          saturation: 100,
        },
      })),
    });
    expect(text.length).toBeGreaterThan(8_000);
    const asked: ModelQuestion[] = [];
    await ask("Put it back", {
      earlier: [
        {
          asked: "Make the room purple",
          at: "2026-12-03T13:04:00Z",
          tools: [
            {
              name: "lights",
              input: {},
              outcome: "answered",
              text,
              isError: false,
            },
          ],
          reply: "The lights are purple.",
          cutOff: false,
        },
      ],
      model: { answers: [answer("Which lights?")], asked },
    });
    expect(
      asked[0]?.messages.find(({ role }) => role === "tool")?.content,
    ).toBe(text);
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
        content: JSON.stringify({ lights: [lit("Desk Lamp")] }),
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

  it("runs each call with its input, one after the other", async () => {
    const steps: string[] = [];
    let finishLights = () => {};
    const { calls } = await ask("make it cosy in here", {
      tools: {
        lights: () => {
          steps.push("lights started");
          return new Promise((resolve) => {
            finishLights = () => {
              steps.push("lights finished");
              resolve(json({ lights: [lit("Desk Lamp")] }));
            };
            setTimeout(() => finishLights(), 5);
          });
        },
        run: () => {
          steps.push("run started");
          return json({ type: "mood", result: { switched: 1, failed: [] } });
        },
      },
      model: {
        answers: [
          answer(lights, { tool: "run", input: { key: "office-evening" } }),
          answer("Done."),
        ],
      },
    });
    expect(calls.slice(2)).toEqual([
      { name: "lights", input: lights.input },
      { name: "run", input: { key: "office-evening" } },
    ]);
    expect(steps).toEqual(["lights started", "lights finished", "run started"]);
  });

  it("cancels the answer and acts on nothing when a newer request takes over", async () => {
    const controller = new AbortController();
    let cancelled = false;
    const streaming: ModelAnswer = {
      async *[Symbol.asyncIterator]() {
        yield {
          type: "tool",
          id: "call-0",
          name: "lights",
          input: lights.input,
        };
        controller.abort();
        await new Promise((resolve) => setTimeout(resolve, 0));
        yield {
          type: "end",
          stop: "cancelled",
          tokens: { read: 1, written: 1 },
        };
      },
      text: async () => "",
      cancel: async () => {
        cancelled = true;
      },
    };
    const { calls, replies } = await ask("make it cosy", {
      controller,
      model: { answers: [streaming] },
    });
    expect(cancelled).toBe(true);
    expect(calls.map(({ name }) => name)).not.toContain("lights");
    expect(replies).toEqual([]);
  });

  it.each([
    ["en", "Done.", "Done."],
    ["de", "Erledigt.", "Done"],
    ["de", "Erledigt.", "fertig!"],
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

  it("says Done in the request's language, without the chime, when nothing changed", async () => {
    const { replies } = await ask("make it cosy", {
      model: { answers: [answer("Done.")] },
    });
    expect(replies).toEqual([{ text: "Done." }]);
    const german = await ask("mach es gemütlich", {
      language: "de",
      model: { answers: [answer("Done.")] },
    });
    expect(german.replies).toEqual([{ text: "Erledigt." }]);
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

  it.each<{ tool: string; refusal: AiToolRefusal }>([
    {
      tool: "history",
      refusal: { code: "areas_off", areas: ["history.read"] },
    },
  ])(
    "confirms a successful change after $tool refused a read",
    async ({ tool, refusal }) => {
      const { replies } = await ask("make it cosy", {
        tools: { [tool]: () => refused(refusal) },
        model: {
          answers: [
            answer({ tool, input: {} }),
            answer(lights),
            answer("Done."),
          ],
        },
      });
      expect(replies).toEqual([{ text: "Done.", confirmation: true }]);
    },
  );

  it.each<{ tool: string; refusal: AiToolRefusal; fallback: string }>([
    {
      tool: "device_command",
      refusal: { code: "areas_off", areas: ["devices.control:switch"] },
      fallback:
        "Das darf ich nicht. Das lässt sich in den Einstellungen unter „Was KI-Agenten nutzen dürfen“ einschalten.",
    },
    {
      tool: "sanctum_example_tidy",
      refusal: {
        code: "offer_off",
        app: "sanctum.example",
        item: "example.tidy",
      },
      fallback:
        "Das darf ich nicht. Das lässt sich in den Einstellungen der App einschalten.",
    },
    {
      tool: "sanctum_example_sweep",
      refusal: {
        code: "offer_needs",
        app: "sanctum.example",
        item: "example.sweep",
        areas: ["people.read"],
        items: [],
      },
      fallback:
        "Das darf ich nicht. Das lässt sich in den Einstellungen unter „Was KI-Agenten nutzen dürfen“ einschalten.",
    },
    {
      tool: "device_command",
      refusal: { code: "device_not_for_agents", device: "device-lock" },
      fallback: "Dieses Gerät kann nur ein Mensch ändern.",
    },
  ])(
    "reports a blocked change ($refusal.code) without either chime",
    async ({ tool, refusal, fallback }) => {
      const explanation = "Das Licht ist an. Die andere Aktion ist gesperrt.";
      for (const text of ["Done.", "Erledigt.", explanation]) {
        const { replies } = await ask(
          "mach es gemütlich und erledige den Rest",
          {
            language: "de",
            tools: { [tool]: () => refused(refusal) },
            model: {
              answers: [answer(lights, { tool, input: {} }), answer(text)],
            },
          },
        );
        expect(replies).toEqual([
          { text: text === explanation ? text : fallback },
        ]);
      }
    },
  );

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
      content: "The input must be a JSON object, so nothing ran. It was: [1]",
    });
  });

  it.each([
    { length: "short", body: "cosy", shown: 'cosy"}}' },
    {
      length: "long",
      body: "x".repeat(2_000),
      shown: `${"x".repeat(1_975)}… (cut short)`,
    },
  ])(
    "shows the model its $length input that isn't valid JSON, within a limit",
    async ({ body, shown }) => {
      const asked: ModelQuestion[] = [];
      const prefix = '{"room":"office","look":"';
      const sent = `${prefix}${body}"}}`;
      const { calls, replies } = await ask("make it cosy", {
        model: {
          answers: [
            answer({ tool: "lights", input: sent }),
            answer({ tool: "lights", input: { room: "office", look: "cosy" } }),
            answer("Done."),
          ],
          asked,
        },
      });
      expect(asked[1]!.messages.at(-1)).toEqual({
        role: "tool",
        toolCallId: "call-0",
        content: `The input must be a JSON object, so nothing ran. It was: ${prefix}${shown}`,
      });
      expect(calls.filter(({ name }) => name === "lights")).toHaveLength(1);
      expect(replies).toHaveLength(1);
    },
  );

  it("says its words on one line, without markdown, short enough to send", async () => {
    const { replies } = await ask("tell me about the lights", {
      model: {
        answers: [answer("**The Office**\n\n- is `on`", "x".repeat(5_000))],
      },
    });
    expect(replies[0]!.text.startsWith("The Office is on")).toBe(true);
    expect(replies[0]!.text).toHaveLength(replyTextMaxLength);
    // What isn't markdown stays.
    expect(
      (await ask("what's 2*3", { model: { answers: [answer("2*3 is 6.")] } }))
        .replies,
    ).toEqual([{ text: "2*3 is 6." }]);
  });

  it("confirms only a change that went through", async () => {
    const offline = () =>
      json({ lights: [lit("Desk Lamp", "offline"), lit("Floor Lamp")] });
    // A light that didn't answer is a problem, even when the tool isn't.
    expect(
      (
        await ask("make it cosy", {
          tools: { lights: offline },
          model: { answers: [answer(lights), answer("Done.")] },
        })
      ).replies,
    ).toEqual([{ text: "Some of that didn't work.", problem: true }]);
    // Nothing changed: no chime in place of words.
    expect(
      (
        await ask("make it cosy", {
          tools: {
            lights: () => json({ lights: [lit("Desk Lamp", "offline")] }),
          },
          model: { answers: [answer(lights), answer("Done.")] },
        })
      ).replies,
    ).toEqual([{ text: "Some of that didn't work.", problem: true }]);
    // Lights already as asked are what was asked.
    expect(
      (
        await ask("make it cosy", {
          tools: {
            lights: () =>
              json({
                lights: [
                  lit("Desk Lamp"),
                  lit("Floor Lamp", "skipped", "already"),
                ],
              }),
          },
          model: { answers: [answer(lights), answer("Done.")] },
        })
      ).replies,
    ).toEqual([{ text: "Done.", confirmation: true }]);
    // A read changes nothing.
    expect(
      (
        await ask("is the lamp on", {
          model: {
            answers: [
              answer({ tool: "home_overview", input: {} }),
              answer("Done."),
            ],
          },
        })
      ).replies,
    ).toEqual([{ text: "Done." }]);
  });

  it("keeps its question within what the core takes", async () => {
    const asked: ModelQuestion[] = [];
    // An answer too long to pass on: the model is told to ask for less.
    await ask("what happened this month", {
      tools: { history: () => json({ states: "x".repeat(200_000) }) },
      model: {
        answers: [answer({ tool: "history", input: {} }), answer("Too much.")],
        asked,
      },
    });
    expect(asked[1]!.messages.at(-1)).toEqual({
      role: "tool",
      toolCallId: "call-0",
      content:
        "The answer was too long to pass on. Ask for less, such as a shorter stretch of time.",
    });
    // More calls in one answer than the core takes back.
    const many = Array.from({ length: 65 }, () => lights);
    expect(
      (await ask("make it cosy", { model: { answers: [answer(...many)] } }))
        .replies,
    ).toEqual([tooLong]);
    // Earlier exchanges keep their last 16 calls, their answers cut short.
    const earlier: EarlierExchange[] = [
      {
        asked: "make it cosy",
        at: "2026-12-03T13:04:00Z",
        tools: Array.from({ length: 70 }, (_, index) => ({
          name: "history",
          input: { index },
          outcome: "answered" as const,
          text: "y".repeat(10_000),
          isError: false,
        })),
        reply: "Done.",
        cutOff: false,
      },
    ];
    const followUp: ModelQuestion[] = [];
    await ask("a bit more", {
      earlier,
      model: { answers: [answer("How much?")], asked: followUp },
    });
    const [, , , , replayed, ...results] = followUp[0]!.messages;
    expect(replayed).toMatchObject({ role: "assistant" });
    const calls = (replayed as { toolCalls: { input: unknown }[] }).toolCalls;
    expect(calls).toHaveLength(16);
    expect(calls[0]!.input).toEqual({ index: 54 });
    expect(results[0]!.content).toBe(`${"y".repeat(8_000)}… (cut short)`);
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
      // What it had changed by then is said.
      {
        text: "That took too long, so I stopped. I had already changed Desk Lamp.",
        problem: true,
      },
    ],
  ])("says so when the model %s", async (_case, options, reply) => {
    expect((await ask("make it cosy", options)).replies).toEqual([reply]);
  });

  it("says what it had changed when the model stops partway", async () => {
    const stops = [
      { type: "end", stop: "unavailable", tokens: { read: 0, written: 0 } },
    ] as const;
    const { replies } = await ask("make it cosy", {
      model: { answers: [answer(lights), [...stops]] },
    });
    expect(replies).toEqual([
      {
        text: "The AI model stopped partway. It had already changed Desk Lamp.",
        problem: true,
      },
    ]);
    const german = await ask("mach es gemütlich", {
      language: "de",
      model: { answers: [answer(lights), [...stops]] },
    });
    expect(german.replies).toEqual([
      {
        text: "Das KI-Modell hat mittendrin aufgehört. Geändert hatte es schon Desk Lamp.",
        problem: true,
      },
    ]);
  });

  it("names the lights changed before the command limit stopped a batch", async () => {
    const limited = {
      ...refused({ code: "limited", what: "device_commands" }),
      text: JSON.stringify({
        error: "limited",
        lights: [lit("Desk Lamp"), lit("Floor Lamp", "failed", "limited")],
      }),
    };
    const { replies } = await ask("make it cosy", {
      tools: { lights: () => limited },
      model: {
        answers: [
          answer(lights),
          [
            {
              type: "end",
              stop: "unavailable",
              tokens: { read: 0, written: 0 },
            },
          ],
        ],
      },
    });
    expect(replies).toEqual([
      {
        text: "The AI model stopped partway. It had already changed Desk Lamp.",
        problem: true,
      },
    ]);
  });

  it("asks back with the answers to pick, and ends the turn there", async () => {
    const asked: ModelQuestion[] = [];
    const question = {
      tool: "ask",
      input: {
        question: "Which lamp?",
        detail: "There are two.",
        options: [
          { label: "Desk Lamp", detail: "Office" },
          { label: "Floor Lamp", detail: "Living Room" },
        ],
      },
    };
    const { calls, replies } = await ask("turn on the lamp please", {
      how: "typed",
      model: { answers: [answer(lights, question), answer("Done.")], asked },
    });
    expect(replies).toEqual([
      {
        text: "Which lamp?",
        ask: {
          question: "Which lamp?",
          detail: "There are two.",
          several: false,
          options: [
            { label: "Desk Lamp", detail: "Office" },
            { label: "Floor Lamp", detail: "Living Room" },
          ],
        },
      },
    ]);
    // Only the Assistant's lookups run. The model's light command waits.
    expect(calls.map(({ name }) => name)).toEqual([
      "home_overview",
      "entities",
    ]);
    expect(asked).toHaveLength(1);
  });

  it.each([
    ["en", false, "Which lamp? Desk Lamp (Office) or Floor Lamp."],
    ["de", false, "Which lamp? Desk Lamp (Office) oder Floor Lamp."],
    ["en", true, "Which lamp? Desk Lamp (Office) and Floor Lamp."],
  ] as const)(
    "says the answers it offers when asked aloud (%s, several: %s)",
    async (language, several, text) => {
      const question = {
        tool: "ask",
        input: {
          question: "Which lamp?",
          several,
          options: [
            { label: "Desk Lamp", detail: "Office" },
            { label: "Floor Lamp" },
          ],
        },
      };
      const { replies } = await ask("turn on the lamp please", {
        how: "spoken",
        language,
        model: { answers: [answer(question)] },
      });
      expect(replies).toMatchObject([{ text, ask: { several } }]);
    },
  );

  it("asks in words when the answers don't fit a card", async () => {
    const options = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ label: `Lamp ${index}` }));
    for (const count of [1, 6]) {
      const { replies } = await ask("turn on the lamp please", {
        model: {
          answers: [
            answer({
              tool: "ask",
              input: { question: "Which lamp?", options: options(count) },
            }),
          ],
        },
      });
      expect(replies).toEqual([{ text: "Which lamp?" }]);
    }
  });

  it("tells the model a question without words is wrong", async () => {
    const asked: ModelQuestion[] = [];
    const { replies } = await ask("turn on the lamp please", {
      model: {
        answers: [
          answer({ tool: "ask", input: { options: [] } }),
          answer("Which lamp?"),
        ],
        asked,
      },
    });
    expect(replies).toEqual([{ text: "Which lamp?" }]);
    expect(asked[1]!.messages.at(-1)).toMatchObject({
      role: "tool",
      content: "Give the question, and the answers it offers.",
    });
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

  it("asks the model for a room the home doesn't have, and never for a known command", async () => {
    const asked: ModelQuestion[] = [];
    const { replies } = await ask("Schalte das Licht im Büro aus", {
      language: "de",
      model: { answers: [answer(lights), answer("Fertig.")], asked },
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
