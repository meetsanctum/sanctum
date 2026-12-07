import { describe, expect, it } from "vitest";

import { deviceTriggerPresets } from "../src/workflows/device-presets.js";
import { changeFires } from "../src/workflows/graph.js";

// A thermostat's Stops heating fires as heating ends, not as one in auto
// moves between idle and cooling, nor as it stops saying what it does.

const state = (action: string | null) => ({ mode: "auto", action });

describe("a thermostat's Stops heating", () => {
  it("fires only as known heating ends", () => {
    const stop = deviceTriggerPresets.find(
      (preset) => preset.title.en === "Stops heating",
    )!.config;
    for (const [before, after, fires] of [
      ["heating", "idle", true],
      ["heating", "cooling", true],
      ["idle", "cooling", false],
      ["cooling", "idle", false],
      [null, "idle", false],
      ["heating", null, false],
    ] as const) {
      expect(
        changeFires(stop, state(before), state(after)),
        `${before} to ${after}`,
      ).toBe(fires);
    }
  });
});

it("fires a custom not_equals trigger as a value moves between other values", () => {
  const predicate = {
    field: "activity",
    operator: "not_equals" as const,
    value: "playing",
  };
  expect(
    changeFires(predicate, { activity: "paused" }, { activity: "idle" }),
  ).toBe(true);
  expect(
    changeFires(predicate, { activity: "idle" }, { activity: "idle" }),
  ).toBe(false);
  expect(
    changeFires(predicate, { activity: "idle" }, { activity: "playing" }),
  ).toBe(false);
});
