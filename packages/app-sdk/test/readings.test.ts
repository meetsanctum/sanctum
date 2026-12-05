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
    const state = { mode: "heat", target: 20, heating: true };
    expect(thermostatState.safeParse({ ...state, current: min }).success).toBe(
      true,
    );
    expect(thermostatState.safeParse({ ...state, current: max }).success).toBe(
      true,
    );
    expect(
      thermostatState.safeParse({ ...state, current: max + 1 }).success,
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

  it("keeps a thermostat's mode and target, with no temperature it goes by", () => {
    expect(
      withoutImpossibleReadings(
        "thermostat",
        {},
        { mode: "off", target: 24, current: -275.1, heating: false },
      ),
    ).toEqual({
      state: { mode: "off", target: 24, current: null, heating: false },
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
      withoutImpossibleReadings("thermostat", {}, { target: 400 }),
    ).toEqual({ state: { target: 400 }, readingError: false });
    expect(withoutImpossibleReadings("switch", {}, { on: true })).toEqual({
      state: { on: true },
      readingError: false,
    });
  });
});
