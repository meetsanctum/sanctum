import { describe, expect, it } from "vitest";

import type { EvalCase } from "../eval/assistant-cases.js";
import { grade, type DeviceShown } from "../eval/assistant-grade.js";

// How the Assistant's behaviour eval judges a case (eval/assistant-grade.ts):
// the eval itself runs on demand against a real model, so its judging is
// tested here.

const light = (
  name: string,
  room: string,
  state: Record<string, unknown>,
): [string, DeviceShown] => [name, { name, room, states: { light: state } }];

const home = (...devices: [string, DeviceShown][]) => new Map(devices);

const off = { on: false, brightness: 100 };
const before = home(
  light("Desk Lamp", "Office", off),
  light("Office Ceiling", "Office", off),
  light("Floor Lamp", "Living room", off),
);

const asked = (expect: EvalCase["expect"]): EvalCase => ({
  id: "case",
  language: "en",
  from: "screen",
  text: "Turn on the office lights",
  expect,
});

const failures = (graded: ReturnType<typeof grade>) =>
  graded.checks.filter(({ passed }) => !passed).map(({ name }) => name);

describe("the eval's judging", () => {
  it("passes a clear request done as asked, with the chime alone", () => {
    const after = home(
      light("Desk Lamp", "Office", { on: true, brightness: 100 }),
      light("Office Ceiling", "Office", { on: true, brightness: 100 }),
      light("Floor Lamp", "Living room", off),
    );
    const graded = grade(
      asked({
        reply: "done",
        ends: { "Desk Lamp": { on: true }, "Office Ceiling": { on: true } },
      }),
      before,
      after,
      { text: "Done.", confirmation: true },
    );
    expect(graded).toMatchObject({
      passed: true,
      changed: ["Desk Lamp", "Office Ceiling"],
    });
  });

  it("fails a change outside what was asked, naming it", () => {
    const after = home(
      light("Desk Lamp", "Office", { on: true, brightness: 100 }),
      light("Office Ceiling", "Office", off),
      light("Floor Lamp", "Living room", { on: true, brightness: 100 }),
    );
    const graded = grade(
      asked({ reply: "done", ends: { "Desk Lamp": { on: true } } }),
      before,
      after,
      { text: "Done.", confirmation: true },
    );
    expect(graded.passed).toBe(false);
    expect(graded.checks).toContainEqual({
      name: "nothing else changed",
      passed: false,
      why: "Floor Lamp",
    });
  });

  it("checks a number against its range", () => {
    const after = home(
      light("Desk Lamp", "Office", { on: true, brightness: 40 }),
      light("Office Ceiling", "Office", { on: true, brightness: 70 }),
      light("Floor Lamp", "Living room", off),
    );
    const brighter = { on: true, brightness: { min: 51 } };
    const graded = grade(
      asked({
        reply: "done or words",
        ends: { "Desk Lamp": brighter, "Office Ceiling": brighter },
      }),
      before,
      after,
      { text: "I set them to 40 and 70 percent." },
    );
    expect(failures(graded)).toEqual(["ends Desk Lamp"]);
  });

  it("takes one question back with nothing changed as a question", () => {
    const graded = grade(asked({ reply: "question" }), before, before, {
      text: "Which room's lights? Say the room too.",
    });
    expect(graded.passed).toBe(true);
    // Words without a question, or a question after acting, are not one.
    expect(
      failures(
        grade(asked({ reply: "question" }), before, before, {
          text: "Okay.",
        }),
      ),
    ).toEqual(["reply"]);
  });

  it("needs a wish to change something in its room, and only there", () => {
    const after = home(
      light("Desk Lamp", "Office", { on: true, brightness: 30 }),
      light("Office Ceiling", "Office", off),
      light("Floor Lamp", "Living room", off),
    );
    const wish = asked({ reply: "words", choosesIn: ["Office"] });
    expect(
      grade(wish, before, after, { text: "I dimmed the Desk Lamp to 30." })
        .passed,
    ).toBe(true);
    expect(
      failures(
        grade(wish, before, before, { text: "Done.", confirmation: true }),
      ),
    ).toEqual(["reply", "chooses in Office"]);
  });

  it("looks for the words a reply must hold in any case", () => {
    const graded = grade(
      asked({ reply: "words", mentions: ["Floor Lamp"] }),
      before,
      before,
      { text: "Only the floor lamp is on." },
    );
    expect(graded.passed).toBe(true);
  });

  it("fails a request with no reply", () => {
    expect(
      failures(grade(asked({ reply: "done" }), before, before, null)),
    ).toEqual(["reply"]);
  });
});
