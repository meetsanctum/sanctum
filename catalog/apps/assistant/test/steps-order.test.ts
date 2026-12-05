import {
  requestStepLimits,
  requestStepsSchema,
  type RequestStep,
} from "@meetsanctum/app-sdk";
import { expect, it } from "vitest";

import { createSteps } from "../src/steps.js";
import { json, refused } from "./request-support.js";

it("keeps step IDs when checks and corrected mistakes disappear", () => {
  let latest: RequestStep[] = [];
  const steps = createSteps({
    language: "en",
    onChange: (list) => {
      latest = requestStepsSchema.parse(list);
    },
  });
  steps.thinking()();
  steps.tool("entities", {})(json({ entities: [] }));
  const thought = steps.thinking();
  expect(latest.map((step) => step.id)).toEqual([0, 1, 2]);

  const mistaken = steps.tool("announce", {});
  expect(latest.map((step) => step.id)).toEqual([0, 2, 3]);
  mistaken(refused({ code: "invalid_input" }));
  expect(latest.map((step) => step.id)).toEqual([0, 1, 2]);

  steps.tool("announce", {})(json({}));
  expect(latest.map((step) => step.id)).toEqual([0, 2, 4]);
  expect(steps.finished().map((step) => step.id)).toEqual([0, 2, 4]);
  thought();
  expect(steps.finished().map((step) => step.id)).toEqual([0, 2, 4]);
});

it("drops the oldest completed thinking before actions and retains failures and running steps", () => {
  let latest: RequestStep[] = [];
  const steps = createSteps({
    language: "en",
    onChange: (list) => {
      latest = requestStepsSchema.parse(list);
    },
  });
  const failed = steps.tool("lights", { place: { kind: "home" }, to: "off" });
  failed(json({ lights: [{ name: "Hall Light", result: "offline" }] }));
  for (let index = 0; index < 20; index++) {
    steps.tool("announce", {})(json({}));
    steps.thinking()();
  }
  steps.thinking();
  const last = steps.tool("lights", { place: { kind: "home" }, to: "off" });
  const expected = [
    0,
    ...Array.from({ length: 12 }, (_, index) => index * 2 + 1),
    ...Array.from({ length: 19 }, (_, index) => index + 24),
  ];
  expect(latest.map((step) => step.id)).toEqual(expected);
  expect(latest.at(-1)).toMatchObject({ state: "running" });
  last(json({ lights: [{ name: "Desk Lamp", result: "offline" }] }));
  expect(latest.map((step) => step.id)).toEqual(expected);
  expect(latest.filter((step) => step.state === "failed")).toHaveLength(2);
  expect(steps.finished()).toHaveLength(requestStepLimits.steps);
  expect(steps.finished().at(-1)).toMatchObject({
    state: "failed",
    devices: [{ name: "Desk Lamp", failed: true }],
  });
});

it("drops the oldest done actions once completed thinking is exhausted", () => {
  let latest: RequestStep[] = [];
  const steps = createSteps({
    language: "en",
    onChange: (list) => {
      latest = requestStepsSchema.parse(list);
    },
  });
  steps.tool("announce", {})(refused({ code: "failed" }));
  for (let index = 0; index < 38; index++) {
    steps.tool("announce", {})(json({}));
  }
  const last = steps.tool("announce", {});
  expect(latest.map((step) => step.id)).toEqual([
    0,
    ...Array.from({ length: 31 }, (_, index) => index + 9),
  ]);
  expect(latest.at(-1)).toMatchObject({ state: "running" });
  last(refused({ code: "failed" }));
  expect(
    steps.finished().filter((step) => step.state === "failed"),
  ).toHaveLength(2);
});
