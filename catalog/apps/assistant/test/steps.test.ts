import { requestStepsSchema } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { answer, askForSteps, json, refused } from "./request-support.js";

// What the Assistant lists of what it does for a request, as it goes and
// with its reply: each change and look in the request's language, and how
// long its model thought, never what it thought.

const officeLight = (
  result: string,
  before: unknown,
  state: unknown,
  name = "Desk Lamp",
) => ({
  device: `device-${name}`,
  capability: "light",
  name,
  result,
  ...(before === undefined ? {} : { before }),
  state,
});

describe("the Assistant's steps", () => {
  it("lists a fast command's change, device by device, without thinking", async () => {
    const { replies, steps, progress } = await askForSteps(
      "turn off the office lights",
      {
        from: "client",
        tools: {
          lights: () =>
            json({
              lights: [
                officeLight(
                  "sent",
                  { on: true, brightness: 80 },
                  { on: false },
                ),
                {
                  ...officeLight(
                    "skipped",
                    undefined,
                    { on: false },
                    "Office Ceiling",
                  ),
                  why: "already",
                },
              ],
            }),
        },
      },
    );
    expect(replies).toEqual([
      { text: "Office lights are off.", confirmation: true },
    ]);
    expect(steps).toEqual([
      {
        kind: "action",
        id: 0,
        does: "change",
        state: "done",
        text: "Turned off the Office lights",
        icon: { kind: "category", category: "lights" },
        devices: [{ name: "Desk Lamp", before: "on", after: "off" }],
      },
    ]);
    // As it went: under way, then done.
    expect(progress.map((list) => list.map(({ state }) => state))).toEqual([
      ["running"],
      ["done"],
    ]);
    expect(requestStepsSchema.safeParse(steps).success).toBe(true);
  });

  it("says each light's state once where only part of it changed", async () => {
    const { steps } = await askForSteps("set the office lights to 30%", {
      from: "client",
      tools: {
        lights: () =>
          json({
            lights: [
              officeLight(
                "sent",
                { on: true, brightness: 80, colorTemperature: 370 },
                { on: true, brightness: 30, colorTemperature: 370 },
              ),
              officeLight(
                "confirmed",
                { on: false },
                { on: true, brightness: 30, hue: 220, saturation: 90 },
                "Floor Lamp",
              ),
            ],
          }),
      },
    });
    expect(steps?.[0]).toMatchObject({
      text: "Set the Office lights to 30 percent",
      devices: [
        { name: "Desk Lamp", before: "80", after: "30 percent, warm white" },
        { name: "Floor Lamp", before: "off", after: "30 percent, blue" },
      ],
    });
  });

  it("keeps a light that didn't answer, marked, and the step failed", async () => {
    const { steps } = await askForSteps("turn off the office lights", {
      from: "client",
      tools: {
        lights: () =>
          json({
            lights: [
              officeLight("sent", { on: true }, { on: false }),
              officeLight("offline", undefined, { on: true }, "Hall Light"),
            ],
          }),
      },
    });
    expect(steps).toEqual([
      expect.objectContaining({
        state: "failed",
        devices: [
          { name: "Desk Lamp", before: "on", after: "off" },
          { name: "Hall Light", after: "didn't answer", failed: true },
        ],
      }),
    ]);
  });

  it("checks rather than changes lights that already were as asked", async () => {
    const { steps } = await askForSteps("turn off the office lights", {
      from: "client",
      tools: {
        lights: () =>
          json({
            lights: [officeLight("skipped", undefined, { on: false })].map(
              (light) => ({ ...light, why: "already" }),
            ),
          }),
      },
    });
    expect(steps).toEqual([
      expect.objectContaining({
        does: "check",
        state: "done",
        text: "Checked the Office lights",
      }),
    ]);
  });

  it("words them in the request's language", async () => {
    const { steps } = await askForSteps("schalte das Licht im Office aus", {
      from: "client",
      language: "de",
      tools: {
        lights: () =>
          json({
            lights: [
              officeLight("sent", { on: true, brightness: 40 }, { on: false }),
            ],
          }),
      },
    });
    expect(steps).toEqual([
      expect.objectContaining({
        text: "Licht im Raum Office ausgeschaltet",
        devices: [{ name: "Desk Lamp", before: "an", after: "aus" }],
      }),
    ]);
  });

  it("lists the model's thinking and a mood it ran, by the mood's name and its app", async () => {
    let at = 0;
    const { steps, progress } = await askForSteps("make the office cosy", {
      from: "client",
      now: () => (at += 1_600),
      model: {
        answers: [
          answer({ tool: "entities", input: { type: "mood" } }),
          answer({
            tool: "run",
            input: { app: "sanctum.moods", key: "office-evening" },
          }),
          answer("I started the Evening mood in the Office."),
        ],
      },
    });
    // What it read before the change was looking around.
    expect(steps).toEqual([
      { kind: "thinking", id: 0, state: "done", seconds: 2 },
      { kind: "thinking", id: 2, state: "done", seconds: 2 },
      {
        kind: "action",
        id: 3,
        does: "change",
        state: "done",
        text: "Started the Evening mood",
        icon: { kind: "app", app: "sanctum.moods" },
      },
      { kind: "thinking", id: 4, state: "done", seconds: 2 },
    ]);
    // While it worked, thinking was under way before it was done.
    expect(progress[0]).toEqual([
      { kind: "thinking", id: 0, state: "running" },
    ]);
    // What it read showed until it changed something.
    expect(progress).toContainEqual([
      { kind: "thinking", id: 0, state: "done", seconds: 2 },
      expect.objectContaining({
        does: "check",
        text: "Checked Moods",
        icon: { kind: "app", app: "sanctum.moods" },
      }),
      { kind: "thinking", id: 2, state: "running" },
    ]);
  });

  it("lists what it only looked at, and leaves out what the model got wrong", async () => {
    const { steps } = await askForSteps("what moods are there", {
      from: "client",
      tools: {
        device_command: () => refused({ code: "invalid_input" }),
      },
      model: {
        answers: [
          answer({
            tool: "device_command",
            input: { device: "device-plug", capability: "switch", command: {} },
          }),
          answer({ tool: "entities", input: { type: "mood" } }),
          answer("Evening and Dinner."),
        ],
      },
    });
    expect(steps?.filter((step) => step.kind === "action")).toEqual([
      {
        kind: "action",
        id: 3,
        does: "check",
        state: "done",
        text: "Checked Moods",
        icon: { kind: "app", app: "sanctum.moods" },
      },
    ]);
  });

  it("names a device it switched, with its state before and after", async () => {
    const { steps } = await askForSteps("switch the kettle off", {
      from: "client",
      tools: {
        device_command: () =>
          json({
            device: "device-plug",
            capability: "switch",
            kind: "switch",
            before: { on: true },
            state: { on: false },
            waitingFor: null,
          }),
      },
      model: {
        answers: [
          answer({
            tool: "device_command",
            input: {
              device: "device-plug",
              capability: "switch",
              command: { on: false },
            },
          }),
          answer("Done."),
        ],
      },
    });
    expect(steps?.[1]).toEqual({
      kind: "action",
      id: 1,
      does: "change",
      state: "done",
      text: "Turned off Kettle",
      icon: { kind: "category", category: "switches" },
      devices: [{ name: "Kettle", before: "on", after: "off" }],
    });
  });

  it("marks a change a tool refused as one that didn't work", async () => {
    const { steps } = await askForSteps("switch the kettle off", {
      from: "client",
      tools: {
        device_command: () => refused({ code: "failed" }),
      },
      model: {
        answers: [
          answer({
            tool: "device_command",
            input: {
              device: "device-plug",
              capability: "switch",
              command: { on: false },
            },
          }),
          answer("The Kettle didn't switch off."),
        ],
      },
    });
    expect(steps?.[1]).toMatchObject({
      text: "Turned off Kettle",
      state: "failed",
    });
  });
});
