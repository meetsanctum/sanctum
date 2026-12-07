import { describe, expect, it } from "vitest";

import {
  deviceTypes,
  deviceWords,
  sensorMeasures,
  type SensorMeasure,
} from "../src/index.js";

// What devices are called in each language: a title while a device is in
// no room, and the noun its name calls it after its room's name.

const sensorCases: (readonly SensorMeasure[])[] = [
  ...sensorMeasures.map((measure) => [measure]),
  ["temperature", "humidity"],
];

describe("what a device is called in English", () => {
  it("has a title for each type, none twice, and a noun where a room's name can lead", () => {
    const titles = deviceTypes.map((type) => deviceWords("en", type.id).title);
    expect(new Set(titles).size).toBe(titles.length);
    for (const type of deviceTypes) {
      const { title, noun } = deviceWords("en", type.id);
      // Sentence case, an acronym such as TV keeping its capitals.
      expect(title).toMatch(/^([A-Z][a-z]+(-[a-z]+)?|[A-Z]{2,})( [a-z]+)*$/);
      // A noun is how a name ends, its title or the end of it: "Office
      // motion sensor", and a smart speaker's "Office speaker".
      if (noun !== null) {
        expect(title.toLowerCase().endsWith(noun.toLowerCase()), type.id).toBe(
          true,
        );
        expect(noun, type.id).toMatch(/^([a-z]+|[A-Z]{2,})( [a-z]+)*$/);
      }
    }
    // Only what Sanctum cannot use has none.
    expect(
      deviceTypes
        .filter((type) => deviceWords("en", type.id).noun === null)
        .map((type) => type.id),
    ).toEqual(["unknown"]);
  });

  it("is its type's words, whatever it measures, for any type but a sensor", () => {
    expect(deviceWords("en", "motion", ["illuminance", "temperature"])).toEqual(
      { title: "Motion sensor", noun: "motion sensor" },
    );
    expect(deviceWords("en", "light", ["temperature"])).toEqual({
      title: "Light",
      noun: "light",
    });
  });

  it("is a sensor's one measure, by its own words", () => {
    expect(deviceWords("en", "sensor", ["temperature"])).toEqual({
      title: "Temperature sensor",
      noun: "temperature sensor",
    });
    expect(deviceWords("en", "sensor", ["humidity"]).title).toBe(
      "Humidity sensor",
    );
    expect(deviceWords("en", "sensor", ["illuminance"]).title).toBe(
      "Light sensor",
    );
    // Two readings of the same measure are still one measure.
    expect(
      deviceWords("en", "sensor", ["temperature", "temperature"]).title,
    ).toBe("Temperature sensor");
  });

  it("is an environment sensor for a sensor that measures several things", () => {
    for (const measures of [
      ["temperature", "humidity"],
      ["temperature", "humidity", "illuminance"],
    ] as const) {
      expect(deviceWords("en", "sensor", measures), measures.join()).toEqual({
        title: "Environment sensor",
        noun: "environment sensor",
      });
    }
  });

  it("is a sensor for one that says no measure", () => {
    expect(deviceWords("en", "sensor")).toEqual({
      title: "Sensor",
      noun: "sensor",
    });
  });

  it("has words for every measure, a title and its noun", () => {
    for (const measures of sensorCases) {
      const { title, noun } = deviceWords("en", "sensor", measures);
      expect(noun).toBe(title.toLowerCase());
    }
  });

  it.each([
    { measures: ["temperature"], title: "Temperature sensor" },
    { measures: ["temperature", "humidity"], title: "Environment sensor" },
    { measures: [], title: "Sensor" },
  ] as const)("returns independent words for $title", ({ measures, title }) => {
    const words = deviceWords("en", "sensor", measures) as { title: string };
    words.title = "Other sensor";
    expect(deviceWords("en", "sensor", measures).title).toBe(title);
  });
});

describe("what a device is called in German", () => {
  it("has a title for each type, none twice, and a noun with its gender and plural where a room's name can lead", () => {
    const titles = deviceTypes.map((type) => deviceWords("de", type.id).title);
    expect(new Set(titles).size).toBe(titles.length);
    for (const type of deviceTypes) {
      const { title, noun } = deviceWords("de", type.id);
      // German capitalizes its nouns, and a title starts with a capital;
      // an adjective before a noun stays small ("Ständig laufendes Gerät").
      expect(title, type.id).toMatch(
        /^\p{Lu}\p{Ll}+( \p{Ll}+)*( \p{Lu}\p{Ll}+)*$/u,
      );
      if (noun !== null) {
        // The noun ends the title, as "Lautsprecher" ends "Smarter
        // Lautsprecher", so "Büro Lautsprecher" names one in the office.
        expect(title.endsWith(noun.singular), type.id).toBe(true);
        expect(noun.singular, type.id).toMatch(/^\p{Lu}\p{Ll}+$/u);
        expect(noun.plural, type.id).toMatch(/^\p{Lu}\p{Ll}+$/u);
        expect(["masculine", "feminine", "neuter"]).toContain(noun.gender);
      }
    }
    expect(
      deviceTypes
        .filter((type) => deviceWords("de", type.id).noun === null)
        .map((type) => type.id),
    ).toEqual(["unknown"]);
  });

  it("words sensors by what they measure, as English does", () => {
    expect(deviceWords("de", "sensor", ["temperature"])).toEqual({
      title: "Temperatursensor",
      noun: {
        singular: "Temperatursensor",
        gender: "masculine",
        plural: "Temperatursensoren",
      },
    });
    expect(deviceWords("de", "sensor", ["temperature", "humidity"]).title).toBe(
      "Umgebungssensor",
    );
    expect(deviceWords("de", "sensor").title).toBe("Sensor");
    for (const measures of sensorCases) {
      const { title, noun } = deviceWords("de", "sensor", measures);
      expect(noun?.singular).toBe(title);
    }
  });

  it("names a light, a door and a plug with their genders", () => {
    expect(deviceWords("de", "light").noun).toEqual({
      singular: "Licht",
      gender: "neuter",
      plural: "Lichter",
    });
    expect(deviceWords("de", "door").noun?.gender).toBe("feminine");
    expect(deviceWords("de", "plug").noun?.plural).toBe("Steckdosen");
  });

  it.each([
    { type: "light", measures: [] },
    { type: "sensor", measures: ["temperature"] },
    { type: "sensor", measures: ["temperature", "humidity"] },
  ] as const)(
    "returns an independent noun for $type ($measures)",
    ({ type, measures }) => {
      const { noun } = deviceWords("de", type, measures);
      const next = deviceWords("de", type, measures).noun;
      expect(next).toEqual(noun);
      expect(next).not.toBe(noun);
    },
  );
});
