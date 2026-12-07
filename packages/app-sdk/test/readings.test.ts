import { describe, expect, it } from "vitest";

import {
  isPossibleReading,
  readingRanges,
  thermostatState,
  withoutImpossibleReadings,
} from "../src/index.js";

describe("a reading", () => {
  it("can be anything a home measures, below freezing too", () => {
    expect(isPossibleReading("temperature", -12)).toBe(true);
    expect(isPossibleReading("temperature", 85)).toBe(true);
    expect(isPossibleReading("humidity", 0)).toBe(true);
    expect(isPossibleReading("humidity", 100)).toBe(true);
    expect(isPossibleReading("illuminance", 0)).toBe(true);
    expect(isPossibleReading("illuminance", 110_000)).toBe(true);
  });

  it("can't be what a failed sensor says", () => {
    expect(isPossibleReading("temperature", -275.15)).toBe(false);
    expect(isPossibleReading("temperature", 850)).toBe(false);
    expect(isPossibleReading("humidity", -2)).toBe(false);
    expect(isPossibleReading("humidity", 101)).toBe(false);
    expect(isPossibleReading("illuminance", -1)).toBe(false);
    expect(isPossibleReading("temperature", Number.NaN)).toBe(false);
  });

  it("runs as far as a thermostat's temperatures do", () => {
    const { min, max } = readingRanges.temperature;
    const state = {
      mode: "heat",
      heatTarget: 20,
      coolTarget: null,
      action: "heating",
    };
    expect(
      thermostatState.safeParse({ ...state, temperature: min }).success,
    ).toBe(true);
    expect(
      thermostatState.safeParse({ ...state, temperature: max }).success,
    ).toBe(true);
    expect(
      thermostatState.safeParse({ ...state, temperature: max + 1 }).success,
    ).toBe(false);
  });
});

describe("a report with an impossible reading", () => {
  it("leaves a sensor with no state and an error", () => {
    expect(
      withoutImpossibleReadings(
        "sensor",
        { measures: "humidity" },
        { value: -2 },
      ),
    ).toEqual({ state: null, readingError: true });
  });

  it("keeps a sensor's good reading as it is", () => {
    expect(
      withoutImpossibleReadings(
        "sensor",
        { measures: "temperature" },
        { value: -2 },
      ),
    ).toEqual({ state: { value: -2 }, readingError: false });
  });

  it("keeps a thermostat's mode and targets, with no temperature it goes by", () => {
    const state = {
      mode: "off",
      heatTarget: 24,
      coolTarget: null,
      action: "idle",
    };
    expect(
      withoutImpossibleReadings(
        "thermostat",
        {},
        { ...state, temperature: -275.1 },
      ),
    ).toEqual({
      state: { ...state, temperature: null },
      readingError: true,
    });
  });

  it("leaves what isn't a number to the kind's schema", () => {
    expect(
      withoutImpossibleReadings(
        "sensor",
        { measures: "humidity" },
        { value: "wet" },
      ),
    ).toEqual({ state: { value: "wet" }, readingError: false });
    expect(
      withoutImpossibleReadings("thermostat", {}, { heatTarget: 400 }),
    ).toEqual({ state: { heatTarget: 400 }, readingError: false });
    expect(withoutImpossibleReadings("switch", {}, { on: true })).toEqual({
      state: { on: true },
      readingError: false,
    });
  });
});
