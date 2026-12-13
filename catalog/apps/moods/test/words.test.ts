import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";

import { moodsWords, workflowName } from "../src/words.js";

// Moods' words in German: every entry worded, those German writes as
// English does listed, and how sensors offline are counted in each language.

const { en, de } = moodsWords;

it("words every entry in German", () => {
  expect(
    untranslatedEntries(en, de, [
      "Aurora",
      "Chroma",
      "Papaya",
      "Name",
      "Offline",
      "Baby",
      "Film",
      "Palette",
    ]),
  ).toEqual([]);
});

it("counts the sensors offline and those still seeing motion", () => {
  expect([
    en.onlySomeSee("Hall", 1, "Door and Stairs", 2),
    en.noneSee("Hall and Door", 2, "off"),
  ]).toEqual([
    "Hall is offline, so only Door and Stairs see motion until it's back.",
    "Hall and Door are offline, so motion can't turn the lights off until they're back.",
  ]);
  expect([
    de.onlySomeSee("Hall", 1, "Door und Stairs", 2),
    de.noneSee("Hall und Door", 2, "off"),
  ]).toEqual([
    "Hall ist offline, daher erkennen nur Door und Stairs Bewegung, bis der Sensor wieder online ist.",
    "Hall und Door sind offline, daher kann Bewegung die Lichter nicht ausschalten, bis die Sensoren wieder online sind.",
  ]);
});

it("bounds a workflow name when the press label alone exceeds the limit", () => {
  const press = "Long press ".repeat(12).trimEnd();

  expect(workflowName((name) => `${name}: ${press}`, "Remote")).toHaveLength(
    120,
  );
});
