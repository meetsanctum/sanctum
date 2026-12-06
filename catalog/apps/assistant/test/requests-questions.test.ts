import type { ModelQuestion } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { answer, ask, json, lit } from "./request-support.js";

const lights = { tool: "lights", input: { place: { kind: "home" }, to: "on" } };

describe("the Assistant asking back", () => {
  it("asks the model which room a first screen request means", async () => {
    const asked: ModelQuestion[] = [];
    const question = {
      question: "Which room's lights?",
      options: [{ label: "Office" }, { label: "Kitchen" }],
    };
    const { calls, replies } = await ask("lights on", {
      from: "client",
      model: { answers: [answer({ tool: "ask", input: question })], asked },
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.messages).toHaveLength(4);
    expect(asked[0]!.messages.at(-1)).toEqual({
      role: "user",
      content: "lights on",
    });
    expect(calls).toEqual([{ name: "home_overview", input: {} }]);
    expect(replies).toEqual([
      {
        text: question.question,
        ask: { ...question, several: false },
      },
    ]);
  });

  it("asks which room when a screen's lights request gets no model answer", async () => {
    const { calls, replies } = await ask("lights on", {
      from: "client",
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
    });
    expect(calls).toEqual([{ name: "home_overview", input: {} }]);
    expect(replies).toEqual([{ text: "Which room's lights?" }]);
  });

  it("reports changed lights when the model stops during a screen request", async () => {
    const officeLights = {
      tool: "lights",
      input: { place: { kind: "room", id: "room-office" }, to: "on" },
    };
    const { replies } = await ask("lights on", {
      from: "client",
      tools: { lights: () => json({ lights: [lit("Desk Lamp")] }) },
      model: {
        answers: [
          answer(officeLights),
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
    for (const count of [0, 1, 6]) {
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
      expect(replies).toEqual([{ text: "Which lamp?", question: true }]);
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
});
