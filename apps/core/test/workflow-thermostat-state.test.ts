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

describe("a thermostat's cooling and mode triggers", () => {
  const preset = (title: string) =>
    deviceTriggerPresets.find((each) => each.title.en === title)!.config;

  it("fires Starts and Stops cooling only as known cooling starts and ends", () => {
    const start = preset("Starts cooling");
    const stop = preset("Stops cooling");
    for (const [before, after, starts, stops] of [
      ["idle", "cooling", true, false],
      ["heating", "cooling", true, false],
      ["cooling", "idle", false, true],
      ["cooling", "heating", false, true],
      ["idle", "heating", false, false],
      [null, "cooling", false, false],
      ["cooling", null, false, false],
    ] as const) {
      const at = `${before} to ${after}`;
      expect(changeFires(start, state(before), state(after)), at).toBe(starts);
      expect(changeFires(stop, state(before), state(after)), at).toBe(stops);
    }
  });

  it("fires Switches to cool as a known mode becomes cool", () => {
    const cool = preset("Switches to cool");
    const mode = (mode: string | undefined) => ({ mode, action: "idle" });
    expect(changeFires(cool, mode("heat"), mode("cool"))).toBe(true);
    expect(changeFires(cool, mode("off"), mode("cool"))).toBe(true);
    expect(changeFires(cool, mode("cool"), mode("cool"))).toBe(false);
    expect(changeFires(cool, mode("cool"), mode("auto"))).toBe(false);
    expect(changeFires(cool, mode(undefined), mode("cool"))).toBe(false);
  });

  it("offers a trigger for each mode, Turns off for off", () => {
    expect(
      deviceTriggerPresets
        .filter(
          (each) => "field" in each.config && each.config.field === "mode",
        )
        .map((each) => [
          (each.config as { value?: unknown }).value,
          each.title.en,
        ]),
    ).toEqual([
      ["off", "Turns off"],
      ["heat", "Switches to heat"],
      ["cool", "Switches to cool"],
      ["auto", "Switches to auto"],
    ]);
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
