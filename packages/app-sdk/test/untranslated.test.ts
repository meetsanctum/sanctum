import { describe, expect, it } from "vitest";

import { de as deviceDe } from "../src/device-words.de.js";
import { en as deviceEn } from "../src/device-words.en.js";
import { de as permissionDe } from "../src/permission-words.de.js";
import { en as permissionEn } from "../src/permission-words.en.js";

// The types require entries in both languages. This checks that German
// entries contain words and that only the listed words match English.

const sameInBoth = new Set(["Sensor"]);

/**
 * Empty German entries and ones that match English, ignoring case. Checks
 * each string and what each function writes for sample values.
 */
function translationProblems(en: unknown, de: unknown, path = ""): string[] {
  if (typeof de === "string") {
    if (!de.trim()) return [`${path}: blank`];
    return typeof en === "string" &&
      en.toLowerCase() === de.toLowerCase() &&
      !sameInBoth.has(de)
      ? [`${path}: “${de}”`]
      : [];
  }
  if (typeof de === "function") {
    const source = typeof en === "function" ? en : undefined;
    const samples = Array.from(
      { length: (source ?? de).length },
      (_, at) => 7 + at,
    );
    return translationProblems(
      source?.(...samples),
      de(...samples),
      `${path}()`,
    );
  }
  if (typeof de === "object" && de !== null) {
    return Object.entries(de).flatMap(([key, entry]) =>
      translationProblems(
        (en as Record<string, unknown> | null)?.[key],
        entry,
        path ? `${path}.${key}` : key,
      ),
    );
  }
  return [];
}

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
