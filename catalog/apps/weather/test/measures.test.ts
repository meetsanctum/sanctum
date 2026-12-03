import { describe, expect, it } from "vitest";

import {
  fallLine,
  fallOf,
  uvLevel,
  uvLine,
  windFrom,
  windLine,
} from "../src/measures.js";
import { weatherWords } from "../src/words.js";
import { forecast } from "./sample.js";

// Today's measures on Weather's page.

const day = forecast.days[1]!;
const time = (instant: string) => instant.slice(11, 16);

describe("what falls today", () => {
  it("is rain in millimetres", () => {
    expect(fallOf(day)).toEqual({ kind: "rain", amount: 6.5 });
    expect(fallOf({ ...day, precipitationSumMm: 0 })).toEqual({
      kind: "rain",
      amount: 0,
    });
  });

  it("is snow in centimetres when most of it falls as snow", () => {
    // 6.4 cm of snow is about 9 mm of water.
    expect(
      fallOf({ ...day, precipitationSumMm: 9.1, snowfallSumCm: 6.4 }),
    ).toEqual({ kind: "snow", amount: 6.4 });
    // A little sleet in a day of rain.
    expect(
      fallOf({ ...day, precipitationSumMm: 12, snowfallSumCm: 0.7 }),
    ).toEqual({ kind: "rain", amount: 12 });
  });

  it("is unknown for a day without amounts", () => {
    const { precipitationSumMm, snowfallSumCm, ...bare } = day;
    expect(precipitationSumMm).toBe(6.5);
    expect(snowfallSumCm).toBe(0);

    expect(fallOf(bare)).toEqual({ kind: "rain", amount: null });
    expect(fallOf(undefined)).toEqual({ kind: "rain", amount: null });
  });

  it("says until when, from when, or that none comes", () => {
    const rain = { kind: "rain", amount: 6.5 } as const;
    const until = "2026-10-29T15:00:00.000Z";

    expect(
      fallLine(
        "en",
        rain,
        { kind: "wet-until", sky: "rain", until, hasBreaks: false },
        time,
      ),
    ).toBe("Until 15:00");
    expect(
      fallLine("en", rain, { kind: "wet", sky: "rain", hasBreaks: true }, time),
    ).toBe("Rest of the day");
    expect(
      fallLine("en", rain, { kind: "dry-until", sky: "rain", until }, time),
    ).toBe("From 15:00");
    expect(fallLine("en", rain, { kind: "dry", sky: "overcast" }, time)).toBe(
      "No more today",
    );
    expect(
      fallLine(
        "en",
        { kind: "rain", amount: 0 },
        { kind: "dry", sky: "clear" },
        time,
      ),
    ).toBe("None today");
    // Dry hours ahead don't say that none fell before them.
    expect(
      fallLine(
        "en",
        { kind: "rain", amount: null },
        { kind: "dry", sky: "clear" },
        time,
      ),
    ).toBe("");
    expect(fallLine("en", rain, null, time)).toBe("");
    expect(
      fallLine(
        "de",
        rain,
        { kind: "wet-until", sky: "rain", until, hasBreaks: false },
        time,
      ),
    ).toBe("Bis 15:00");
    expect(fallLine("de", rain, { kind: "dry", sky: "overcast" }, time)).toBe(
      "Heute nichts mehr",
    );
  });
});

describe("the wind", () => {
  it("comes from one of eight directions", () => {
    expect(
      [0, 22, 23, 90, 135, 180, 225, 268, 315, 338, 360].map(
        (degrees) => weatherWords.en.directions[windFrom(degrees)],
      ),
    ).toEqual([
      "North",
      "North",
      "North-east",
      "East",
      "South-east",
      "South",
      "South-west",
      "West",
      "North-west",
      "North",
      "North",
    ]);
  });

  it("says where from and its gusts, with what is known", () => {
    expect(windLine("en", { windDirection: 268, windGustsKmh: 22.3 })).toBe(
      "W, gusts 22",
    );
    expect(windLine("en", { windDirection: 225, windGustsKmh: 22.3 })).toBe(
      "SW, gusts 22",
    );
    expect(windLine("en", { windDirection: 268, windGustsKmh: null })).toBe(
      "West",
    );
    expect(windLine("en", { windDirection: null, windGustsKmh: 22.3 })).toBe(
      "Gusts 22",
    );
    expect(windLine("en", { windDirection: null, windGustsKmh: null })).toBe(
      "",
    );
    expect(windLine("de", { windDirection: 135, windGustsKmh: 22.3 })).toBe(
      "SO, Böen 22",
    );
    expect(windLine("de", { windDirection: 45, windGustsKmh: null })).toBe(
      "Nordost",
    );
    expect(windLine("de", { windDirection: null, windGustsKmh: 22.3 })).toBe(
      "Böen 22",
    );
  });
});

describe("the UV index", () => {
  it("has a word for how strong it is", () => {
    expect([0, 2.4, 2.5, 5, 6, 7.4, 8, 10, 11, 14].map(uvLevel)).toEqual([
      "low",
      "low",
      "moderate",
      "moderate",
      "high",
      "high",
      "veryHigh",
      "veryHigh",
      "extreme",
      "extreme",
    ]);
  });

  it("says how high it gets today", () => {
    expect(uvLine("en", 1.4)).toBe("Low all day");
    expect(uvLine("en", 6.2)).toBe("Up to high");
    expect(uvLine("en", 9)).toBe("Up to very high");
    expect(uvLine("en", null)).toBe("");
    expect(uvLine("en", undefined)).toBe("");
    expect(uvLine("de", 1.4)).toBe("Den ganzen Tag niedrig");
    expect(uvLine("de", 9)).toBe("Bis sehr hoch");
  });
});
