import { requestStepsSchema } from "@meetsanctum/app-sdk";
import { expect, it } from "vitest";

import { createSteps } from "../src/steps.js";
import {
  answer,
  askForSteps,
  json,
  overview,
  refused,
} from "./request-support.js";

it.each([
  { language: "en", count: 2 },
  { language: "en", count: 3 },
  { language: "de", count: 2 },
  { language: "de", count: 3 },
] as const)(
  "bounds complete light sentences in $language for $count names, including checks",
  ({ language, count }) => {
    const progress: unknown[] = [];
    const steps = createSteps({
      language,
      onChange: (list) => progress.push(list),
    });
    const devices = ["A", "B", "C"].slice(0, count).map((letter, index) => ({
      ...overview.devices[0]!,
      id: `light-${index}`,
      name: letter.repeat(90),
    }));
    steps.tool("home_overview", {})(json({ ...overview, devices }));
    const place = {
      kind: "lights",
      lights: devices.map(({ id }) => ({ device: id, capability: "light" })),
    };
    const completed = steps.tool("lights", {
      place,
      set: { brightness: 30, colorTemperature: 370 },
    });
    completed(
      json({
        lights: devices.map(({ name }) => ({
          name,
          result: "sent",
          state: { on: true, brightness: 30, colorTemperature: 370 },
        })),
      }),
    );
    const checked = steps.tool("lights", { place, to: "off" });
    checked(
      json({
        lights: devices.map(({ name }) => ({
          name,
          result: "skipped",
          why: "already",
        })),
      }),
    );
    expect(steps.finished()[0]).toMatchObject({
      text:
        language === "en"
          ? `Set ${count} lights to warm white, 30 percent`
          : `${count} Lichter auf warmweiß, 30 % gestellt`,
    });
    // Checks are visible on a request that changed nothing.
    const checking = createSteps({
      language,
      onChange: (list) => progress.push(list),
    });
    checking.tool("home_overview", {})(json({ ...overview, devices }));
    checking.tool("lights", { place, to: "off" })(
      json({
        lights: devices.map(({ name }) => ({
          name,
          result: "skipped",
          why: "already",
        })),
      }),
    );
    const subject =
      count === 3
        ? language === "en"
          ? "3 lights"
          : "3 Lichter"
        : new Intl.ListFormat(language, { type: "conjunction" }).format(
            devices.map(({ name }) => name),
          );
    expect(checking.finished()[0]).toMatchObject({
      does: "check",
      text: language === "en" ? `Checked ${subject}` : `${subject} nachgesehen`,
    });
    for (const list of [...progress, steps.finished(), checking.finished()]) {
      expect(requestStepsSchema.safeParse(list).success).toBe(true);
    }
  },
);

it("uses the active white mode while retaining a colour in the previous state", async () => {
  const { steps } = await askForSteps("set the office lights to warm white", {
    from: "client",
    tools: {
      lights: () =>
        json({
          lights: [
            {
              name: "Desk Lamp",
              result: "sent",
              before: {
                on: true,
                hue: 220,
                saturation: 90,
                colorTemperature: 370,
                colorMode: "color",
              },
              state: {
                on: true,
                hue: 220,
                saturation: 90,
                colorTemperature: 370,
                colorMode: "temperature",
              },
            },
          ],
        }),
    },
  });
  expect(steps?.[0]).toMatchObject({
    devices: [
      { name: "Desk Lamp", before: "on, blue", after: "on, warm white" },
    ],
  });
});

it.each([2, 0])(
  "preserves whether a partly failed mood changed anything with %s successful devices",
  async (switched) => {
    const { steps } = await askForSteps("make the office cosy", {
      from: "client",
      tools: {
        run: () =>
          json({
            type: "mood",
            result: { switched, failed: [{ device: overview.devices[0]!.id }] },
          }),
      },
      model: {
        answers: [
          answer({ tool: "entities", input: { type: "mood" } }),
          answer({
            tool: "run",
            input: { app: "sanctum.moods", key: "office-evening" },
          }),
          answer("One light didn't answer."),
        ],
      },
    });
    const step = steps?.find((step) => step.kind === "action");
    expect(step).toMatchObject({
      state: "failed",
      devices: [{ name: "Desk Lamp", failed: true }],
    });
    if (switched > 0) expect(step).toHaveProperty("changed", true);
    else expect(step).not.toHaveProperty("changed");
    expect(requestStepsSchema.parse(steps)).toEqual(steps);
  },
);

it.each([true, false])(
  "uses an app tool's read-only classification: %s",
  async (readOnly) => {
    const name = "sanctum_example_preview";
    const { steps } = await askForSteps("show me today's curve", {
      from: "client",
      aiTools: [
        {
          name,
          description: "Reads today's curve",
          input: { type: "object" },
          readOnly,
        },
      ],
      tools: { [name]: () => json({ curve: [] }) },
      model: {
        answers: [
          answer({ tool: "entities", input: { type: "mood" } }),
          answer({ tool: name, input: {} }),
          answer("Here's today's curve."),
        ],
      },
    });
    const actions = steps?.filter((step) => step.kind === "action");
    expect(actions).toHaveLength(readOnly ? 2 : 1);
    expect(actions?.at(-1)).toMatchObject({
      does: readOnly ? "check" : "change",
      state: "done",
      icon: { kind: "app", app: "sanctum.example" },
    });
  },
);

it("leaves out a lights validation mistake corrected by the next call", async () => {
  let calls = 0;
  const input = { place: { kind: "room", id: "room-office" }, to: "off" };
  const { steps, replies } = await askForSteps(
    "try turning the office lights off",
    {
      from: "client",
      tools: {
        lights: () =>
          ++calls === 1
            ? refused({ code: "invalid_input" })
            : json({
                lights: [
                  { name: "Desk Lamp", result: "sent", state: { on: false } },
                ],
              }),
      },
      model: {
        answers: [
          answer({ tool: "lights", input }),
          answer({ tool: "lights", input }),
          answer("Done."),
        ],
      },
    },
  );
  expect(replies[0]).toMatchObject({ confirmation: true });
  expect(steps?.filter((step) => step.kind === "action")).toEqual([
    expect.objectContaining({ state: "done", does: "change" }),
  ]);
});

it("retains per-light failures even when a batch also carries a recoverable refusal", () => {
  const steps = createSteps({ language: "en", onChange: () => {} });
  steps.tool("lights", { place: { kind: "home" }, to: "off" })({
    isError: true,
    refusal: { code: "invalid_input" },
    text: JSON.stringify({
      lights: [
        { name: "Desk Lamp", result: "sent", state: { on: false } },
        { name: "Hall Light", result: "offline" },
      ],
    }),
  });
  expect(steps.finished()).toEqual([
    expect.objectContaining({
      state: "failed",
      devices: [
        { name: "Desk Lamp", after: "off" },
        { name: "Hall Light", after: "didn't answer", failed: true },
      ],
    }),
  ]);
});
