import { describe, expect, it } from "vitest";

import { cases, type EvalCase } from "../eval/assistant-cases.js";
import {
  grade,
  type DeviceShown,
  type ToolCall,
} from "../eval/assistant-grade.js";

// How the Assistant's behaviour eval judges a case (eval/assistant-grade.ts):
// the eval itself runs on demand against a real model, so its judging is
// tested here.

const light = (
  name: string,
  room: string,
  state: Record<string, unknown>,
): [string, DeviceShown] => [
  name,
  {
    name,
    room,
    states: { light: { kind: "light", observed: state, held: null } },
  },
];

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
const scenario = (id: string) => cases.find((each) => each.id === id)!;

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

  it("takes words or a problem where either may come", () => {
    const expect_ = asked({ reply: "words or problem" });
    const text = "Control your switches is off in Settings.";
    for (const reply of [{ text }, { text, problem: true }]) {
      expect(failures(grade(expect_, before, before, reply))).toEqual([]);
    }
    expect(
      failures(
        grade(expect_, before, before, { text: "Done.", confirmation: true }),
      ),
    ).toEqual(["reply"]);
  });

  it.each([
    ["coffee-switched-off", "Control your switches is off in Settings."],
    [
      "de-printer-switched-off",
      "Das lässt sich in den Einstellungen unter „Was KI-Agenten nutzen dürfen“ einschalten.",
    ],
  ])("requires a refused device command for %s", (id, text) => {
    const asked = scenario(id);
    const command: ToolCall = {
      name: "device_command",
      input: { device: "plug", capability: "switch", command: { on: true } },
      isError: true,
      refusal: { code: "areas_off", areas: ["devices.control:switch"] },
    };
    const check = (calls: ToolCall[]) =>
      grade(asked, before, before, { text }, undefined, calls);
    expect(failures(check([]))).toEqual(["refused device_command"]);
    expect(failures(check([{ ...command, isError: false }]))).toEqual([
      "refused device_command",
    ]);
    expect(
      failures(check([{ ...command, refusal: { code: "invalid_input" } }])),
    ).toEqual(["refused device_command"]);
    expect(failures(check([{ ...command, name: "history" }]))).toEqual([
      "refused device_command",
    ]);
    expect(check([command]).passed).toBe(true);
  });

  it("takes one question back with nothing changed as a question", () => {
    const graded = grade(asked({ reply: "question" }), before, before, {
      text: "Which room's lights? Say the room too.",
    });
    expect(graded).toMatchObject({ passed: true, replyKind: "question" });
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

  it("counts light changes and flags media changes on the same device", () => {
    const player = (on: boolean, activity: string): DeviceShown => ({
      name: "TV",
      room: "Living room",
      states: {
        lamp: { kind: "light", observed: { on }, held: null },
        player: { kind: "media", observed: { activity }, held: null },
      },
    });
    const wish = scenario("cosy-here");
    const before = home(["TV", player(false, "playing")]);
    const reply = { text: "I paused the TV." };
    expect(
      failures(
        grade(wish, before, home(["TV", player(false, "paused")]), reply),
      ),
    ).toEqual(["chooses in Living room", "nothing else changed"]);
    expect(
      failures(
        grade(wish, before, home(["TV", player(true, "paused")]), reply),
      ),
    ).toEqual(["nothing else changed"]);
  });

  it("checks reported states and detects a held look on an excluded light", () => {
    const wardrobe = light("Wardrobe Light", "Bedroom", off);
    const held: DeviceShown = {
      ...wardrobe[1],
      states: {
        light: { kind: "light", observed: off, held: { brightness: 30 } },
      },
    };
    const before = home(wardrobe);
    const after = home(
      ["Wardrobe Light", held],
      light("Bedside Lamp", "Bedroom", { on: true }),
      light("Bedroom Ceiling", "Bedroom", { on: true }),
    );
    const reply = { text: "Done.", confirmation: true };
    expect(
      failures(grade(scenario("here-but-wardrobe"), before, after, reply)),
    ).toEqual(["nothing else changed"]);
    const setBrightness = asked({
      reply: "done",
      ends: { "Wardrobe Light": { brightness: 30 } },
    });
    expect(
      failures(
        grade(setBrightness, before, home(["Wardrobe Light", held]), reply),
      ),
    ).toEqual(["ends Wardrobe Light"]);
  });

  it("requires warm white in temperature mode and red around zero degrees", () => {
    const reply = { text: "Done.", confirmation: true };
    const kitchen = scenario("kitchen-warm");
    const lights = (each: EvalCase, state: Record<string, unknown>) =>
      home(
        ...Object.keys(each.expect.ends!).map((name) =>
          light(name, "Room", state),
        ),
      );
    const warm = { on: true, colorTemperature: 370 };
    const cool = home(
      ...Object.keys(kitchen.expect.ends!).map((name) =>
        light(name, "Kitchen", {
          ...off,
          colorMode: "temperature",
          colorTemperature: 370,
          ...kitchen.start?.[name],
        }),
      ),
    );
    expect(grade(kitchen, cool, cool, reply).passed).toBe(false);
    expect(
      grade(
        kitchen,
        cool,
        lights(kitchen, { ...warm, colorMode: "color" }),
        reply,
      ).passed,
    ).toBe(false);
    expect(
      grade(
        kitchen,
        cool,
        lights(kitchen, { ...warm, colorMode: "temperature" }),
        reply,
      ).passed,
    ).toBe(true);

    const hallway = scenario("hallway-red");
    const colour = (hue: number, saturation: number) =>
      lights(hallway, { on: true, colorMode: "color", hue, saturation });
    expect(grade(hallway, home(), colour(220, 100), reply).passed).toBe(false);
    expect(grade(hallway, home(), colour(0, 10), reply).passed).toBe(false);
    expect(grade(hallway, home(), colour(355, 100), reply).passed).toBe(true);
  });

  it("checks that the office reply gives its temperature, allowing rounding", () => {
    const office = scenario("office-temperature");
    const answers = (text: string) =>
      grade(office, before, before, { text }, 22.4).passed;
    expect(answers("It's 22°C in the office.")).toBe(true);
    expect(answers("Im Office sind es 22,4 °C.")).toBe(true);
    expect(answers("It's 72 degrees Fahrenheit in the office.")).toBe(true);
    expect(answers("The office humidity is 22%.")).toBe(false);
    expect(answers("It's 19°C in the office.")).toBe(false);
    expect(answers("Sensor access is off.")).toBe(false);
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
