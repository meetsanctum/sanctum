import { thermostat, type ThermostatFeatures } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { rangeOf, ringOf } from "../src/thermostat";
import { dialModeOf, moveBoth, moveSide } from "../src/thermostat-targets";

// What a thermostat's dial sets in auto: two targets kept at least the
// device's gap apart, one pushing the other along, or both moved at once.

const pump: ThermostatFeatures = {
  modes: ["off", "heat", "cool", "auto"],
  heat: { min: 10, max: 28, step: 0.5 },
  cool: { min: 16, max: 30, step: 0.5 },
  gap: 2,
};
const range = { heatTarget: 20, coolTarget: 24 };

describe("a dial's targets", () => {
  it("sets both in auto, else the side it works towards", () => {
    const state = {
      temperature: 22,
      heatTarget: 20,
      coolTarget: 24,
      action: "idle" as const,
    };
    expect(dialModeOf(pump, { ...state, mode: "auto" })).toBe("auto");
    expect(dialModeOf(pump, { ...state, mode: "cool" })).toBe("cool");
    expect(dialModeOf(pump, { ...state, mode: "off" })).toBe("heat");
  });

  it("spans every target the device takes on one ring", () => {
    expect(ringOf(pump)).toEqual({ min: 10, max: 30, step: 0.5 });
  });

  it("moves one target alone while the other is far enough", () => {
    expect(moveSide(pump, range, "heat", 21.3)).toEqual({
      heatTarget: 21.5,
      coolTarget: 24,
    });
    expect(moveSide(pump, range, "cool", 23)).toEqual({
      heatTarget: 20,
      coolTarget: 23,
    });
  });

  it("pushes the other along past the gap", () => {
    expect(moveSide(pump, range, "heat", 23)).toEqual({
      heatTarget: 23,
      coolTarget: 25,
    });
    expect(moveSide(pump, range, "cool", 19)).toEqual({
      heatTarget: 17,
      coolTarget: 19,
    });
  });

  it("stops short where the other can't go further", () => {
    expect(moveSide(pump, range, "heat", 28)).toEqual({
      heatTarget: 28,
      coolTarget: 30,
    });
    expect(
      moveSide(
        { ...pump, heat: { min: 10, max: 30, step: 0.5 } },
        range,
        "heat",
        30,
      ),
    ).toEqual({ heatTarget: 28, coolTarget: 30 });
    expect(moveSide(pump, range, "cool", 16)).toEqual({
      heatTarget: 14,
      coolTarget: 16,
    });
  });

  it("moves both by a step, or not at all at an end", () => {
    expect(moveBoth(pump, range, 1)).toEqual({
      heatTarget: 20.5,
      coolTarget: 24.5,
    });
    expect(moveBoth(pump, { heatTarget: 27, coolTarget: 30 }, 1)).toBeNull();
    expect(moveBoth(pump, { heatTarget: 10, coolTarget: 16 }, -1)).toBeNull();
  });

  it("keeps the gap when the sides take different steps", () => {
    const features = { ...pump, heat: { min: 10, max: 28, step: 1 } };
    const close = { heatTarget: 20, coolTarget: 22 };
    expect(moveBoth(features, close, 1)).toBeNull();
    expect(moveBoth(features, close, -1)).toEqual({
      heatTarget: 19,
      coolTarget: 21.5,
    });
    const wider = { ...pump, cool: { min: 16, max: 30, step: 1 } };
    expect(moveBoth(wider, close, -1)).toBeNull();
  });

  it("keeps a valid gap with steps converted from Fahrenheit", () => {
    const step = 5 / 9;
    const features = {
      ...pump,
      heat: { min: 10, max: 30, step },
      cool: { min: 10, max: 30, step },
      gap: step * 4,
    };
    const moved = moveBoth(
      features,
      { heatTarget: 10 + step * 18, coolTarget: 10 + step * 22 },
      1,
    );
    expect(moved).not.toBeNull();
    expect(thermostat.supports(features, moved!)).toBe(true);
  });

  it("bounds heating by the highest cooling step below its maximum", () => {
    const features = {
      ...pump,
      heat: { min: 10, max: 30, step: 0.5 },
      cool: { min: 16, max: 30.8, step: 1 },
    };
    const moved = moveSide(
      features,
      { heatTarget: 27, coolTarget: 29 },
      "heat",
      30,
    );
    expect(moved).toEqual({ heatTarget: 28, coolTarget: 30 });
    expect(thermostat.supports(features, moved)).toBe(true);
  });
});

describe("a side's targets", () => {
  it("leave the other side its gap, as far as each dial and field goes", () => {
    expect(rangeOf(pump, "heat")).toEqual(pump.heat);
    const close = { ...pump, cool: { min: 16, max: 27, step: 0.5 } };
    expect(rangeOf(close, "heat")).toEqual({ min: 10, max: 25, step: 0.5 });
    expect(
      rangeOf({ ...pump, heat: { ...pump.heat!, min: 15 } }, "cool"),
    ).toEqual({ min: 17, max: 30, step: 0.5 });
  });
});
