import { describe, expect, it } from "vitest";

import { untranslatedEntries } from "../src/words.js";

import { de as deviceDe } from "../src/device-words.de.js";
import { en as deviceEn } from "../src/device-words.en.js";
import { de as permissionDe } from "../src/permission-words.de.js";
import { en as permissionEn } from "../src/permission-words.en.js";
import { pressWords } from "../src/press-words.js";

// The types require entries in both languages. This checks that German
// entries contain words and that only the listed words match English.

const sameInBoth = ["Router", "Sensor", "Thermostat"];
const translationProblems = (en: unknown, de: unknown) =>
  untranslatedEntries(en, de, sameInBoth);

describe("Sanctum's shared words in German", () => {
  it("translate every permission's words", () => {
    expect(translationProblems(permissionEn, permissionDe)).toEqual([]);
  });

  it("translate every device type's and category's words", () => {
    const english = {
      types: Object.fromEntries(
        Object.entries(deviceEn.types).map(([id, { title, noun }]) => [
          id,
          { title, noun: noun === null ? null : { singular: noun } },
        ]),
      ),
      sensors: deviceEn.sensors,
      environmentSensor: deviceEn.environmentSensor,
      categories: deviceEn.categories,
    };
    expect(translationProblems(english, deviceDe)).toEqual([]);
  });

  it("translate what a remote's presses and buttons are called", () => {
    expect(translationProblems(pressWords.en, pressWords.de)).toEqual([]);
  });

  it("finds an entry left in English, and lets the listed ones be", () => {
    expect(
      translationProblems(
        {
          title: "Lights",
          reach: (host: number) => `Reach ${host}`,
          s: "Sensor",
        },
        {
          title: "Lights",
          reach: (host: number) => `Reach ${host}`,
          s: "Sensor",
        },
      ),
    ).toEqual(["title: “Lights”", "reach(): “Reach 7”"]);
  });

  it("finds empty words and whitespace-only formatter results", () => {
    expect(
      translationProblems(
        { title: "See your rooms", reach: (host: number) => `Reach ${host}` },
        { title: "", reach: (_host: number) => " \t" },
      ),
    ).toEqual(["title: blank", "reach(): blank"]);
  });
});
