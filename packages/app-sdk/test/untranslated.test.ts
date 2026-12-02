import { describe, expect, it } from "vitest";

import { de as deviceDe } from "../src/device-words.de.js";
import { en as deviceEn } from "../src/device-words.en.js";
import { de as permissionDe } from "../src/permission-words.de.js";
import { en as permissionEn } from "../src/permission-words.en.js";

// German words left the same as English's are words someone forgot to
// translate, which the types can't see: a German table only has to have
// every entry. The few that read the same in both are listed here.

const sameInBoth = new Set(["Sensor"]);

/**
 * The paths of a German table's entries that read as English's do, case
 * aside: each string, and what each function writes for sample values.
 */
function sameAsEnglish(en: unknown, de: unknown, path = ""): string[] {
  if (typeof en === "string" && typeof de === "string") {
    return en.toLowerCase() === de.toLowerCase() && !sameInBoth.has(de)
      ? [`${path}: “${de}”`]
      : [];
  }
  if (typeof en === "function" && typeof de === "function") {
    const samples = Array.from({ length: en.length }, (_, at) => 7 + at);
    return sameAsEnglish(en(...samples), de(...samples), `${path}()`);
  }
  if (typeof en === "object" && en !== null) {
    return Object.entries(en).flatMap(([key, entry]) =>
      sameAsEnglish(
        entry,
        (de as Record<string, unknown> | null)?.[key],
        path ? `${path}.${key}` : key,
      ),
    );
  }
  return [];
}

describe("Sanctum's shared words in German", () => {
  it("translate every permission's words", () => {
    expect(sameAsEnglish(permissionEn, permissionDe)).toEqual([]);
  });

  it("translate every device type's and category's words", () => {
    const nouns = (table: typeof deviceDe | typeof deviceEn) => ({
      types: Object.fromEntries(
        Object.entries(table.types).map(([id, { title, noun }]) => [
          id,
          {
            title,
            noun: typeof noun === "object" && noun ? noun.singular : noun,
          },
        ]),
      ),
      sensors: Object.fromEntries(
        Object.entries(table.sensors).map(([id, { title }]) => [id, title]),
      ),
      environmentSensor: table.environmentSensor.title,
      categories: table.categories,
    });
    expect(sameAsEnglish(nouns(deviceEn), nouns(deviceDe))).toEqual([]);
  });

  it("finds an entry left in English, and lets the listed ones be", () => {
    expect(
      sameAsEnglish(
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
});
