import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";

import { condition } from "../src/conditions.js";
import { weatherWords } from "../src/words.js";

// Weather's words in German: every entry worded, and the sky as each WMO
// weather code says it.

// The wind's names and compass points that German writes as English does.
const sameInBoth = ["Wind", "West", "N", "S", "W", "SW", "NW"];

it("words every entry in German", () => {
  expect(
    untranslatedEntries(weatherWords.en, weatherWords.de, sameInBoth),
  ).toEqual([]);
});

it("names the sky in each language", () => {
  const skies = [0, 2, 3, 45, 61, 73, 81, 95, 99].map(
    (code) => condition(code).sky,
  );
  expect(skies.map((sky) => weatherWords.en.conditions[sky])).toEqual([
    "Clear",
    "Partly cloudy",
    "Overcast",
    "Fog",
    "Light rain",
    "Snow",
    "Showers",
    "Thunderstorm",
    "Thunderstorm with hail",
  ]);
  expect(skies.map((sky) => weatherWords.de.conditions[sky])).toEqual([
    "Klar",
    "Teilweise bewölkt",
    "Bedeckt",
    "Nebel",
    "Leichter Regen",
    "Schneefall",
    "Schauer",
    "Gewitter",
    "Gewitter mit Hagel",
  ]);
  expect(condition(0, false)).toEqual({ sky: "clear", icon: "moon" });
  expect(condition(null)).toEqual({ sky: "unknown", icon: "cloud" });
});

it("keeps the card's values in every language's lines", () => {
  const tokens = (line: string) => line.match(/\{\w+\}/g);
  for (const words of [weatherWords.en, weatherWords.de]) {
    expect(tokens(words.skyHighLowRain("Sky"))).toEqual([
      "{high}",
      "{low}",
      "{rain}",
    ]);
    expect(tokens(words.skyHighLow("Sky"))).toEqual(["{high}", "{low}"]);
  }
});
