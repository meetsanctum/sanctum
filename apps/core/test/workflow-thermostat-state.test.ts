import { describe, expect, it } from "vitest";

import { deviceTriggerPresets } from "../src/workflows/device-presets.js";
import { changeFires, statePasses } from "../src/workflows/graph.js";
import { comparedState } from "../src/workflows/media.js";

const state = (action: string | null) =>
  comparedState("thermostat", { mode: "auto", action }, undefined);

const savedHeating = {
  field: "heating",
  operator: "is_on" as const,
  fromKnown: true,
};
const savedStopped = { ...savedHeating, operator: "is_off" as const };

describe("thermostat activity in workflows", () => {
  it("keeps saved heating triggers and conditions working with action reports", () => {
    expect(changeFires(savedHeating, state("idle"), state("heating"))).toBe(
      true,
    );
    expect(changeFires(savedStopped, state("heating"), state("idle"))).toBe(
      true,
    );
    expect(statePasses(savedHeating, state("heating"))).toBe(true);
    expect(statePasses(savedHeating, state("cooling"))).toBe(false);
  });

  it("fires Stops heating only as known heating ends", () => {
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
