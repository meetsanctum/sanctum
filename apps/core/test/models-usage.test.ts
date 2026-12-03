import { expect, it } from "vitest";

import { modelTokens } from "../src/models/schema.js";
import { createModelUsage } from "../src/models/usage.js";
import { testCore } from "./support.js";

it("lists all current models before earlier models and orders history by last use", async () => {
  const core = await testCore({ startsAt: "2026-11-23T12:00:00Z" });
  const dayOf = (date: Date) => date.toISOString().slice(0, 10);
  const { count, usage } = createModelUsage(core.db, dayOf, core.now);
  const rows = [
    { id: "office", model: "current", modelName: "Current" },
    { id: "studio", model: "studio-model", modelName: "Studio" },
  ];
  const first = { sourceId: "office", model: "first", modelName: "First" };
  const second = { sourceId: "office", model: "second", modelName: "Second" };
  const tokens = { read: 8, written: 2 };
  count(first, "check", tokens);
  core.advance(1_000);
  count(second, "check", tokens);

  expect(usage(rows, []).models.map(({ model }) => model)).toEqual([
    "current",
    "studio-model",
    "second",
    "first",
  ]);

  core.advance(1_000);
  count({ ...first, modelName: "Renamed First" }, "check", tokens);
  expect(
    usage(rows, [])
      .models.slice(2)
      .map(({ modelName, tokens }) => ({
        modelName,
        today: tokens.at(-1),
      })),
  ).toEqual([
    { modelName: "Renamed First", today: 20 },
    { modelName: "Second", today: 10 },
  ]);
});

it("limits the display name copied onto a daily token row", async () => {
  const core = await testCore();
  const dayOf = (date: Date) => date.toISOString().slice(0, 10);
  const { count } = createModelUsage(core.db, dayOf, core.now);
  const model = { sourceId: "office", model: "example" };
  const tokens = { read: 8, written: 2 };
  count({ ...model, modelName: "a".repeat(10_000) }, "check", tokens);
  const saved = () => core.db.select().from(modelTokens).get();
  expect(saved()).toMatchObject({
    tokens: 10,
    modelName: "a".repeat(256),
  });

  count({ ...model, modelName: "b".repeat(10_000) }, "check", tokens);
  expect(saved()).toMatchObject({
    tokens: 20,
    modelName: "b".repeat(256),
  });
});
