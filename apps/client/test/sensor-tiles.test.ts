import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { oneTilePerDevice, sectionsOfRoom } from "../src/device-tile-sections";
import { tilesOf } from "../src/device-tiles";
import {
  climateMeasures,
  readingsOf,
  readingsText,
  sensorReadings,
} from "../src/readings";
import {
  climate,
  device,
  light,
  places,
  plug,
  reading,
  remote,
} from "./device-tiles-fixtures";

describe("a sensor's tile", () => {
  it("is one for its device, with what it reads now", () => {
    const tiles = tilesOf(
      "en",
      [climate("office", "living", 21.47, 48.4)],
      places,
    );

    expect(tiles).toEqual([
      expect.objectContaining({
        key: "office/temperature",
        kind: "sensor",
        name: "office sensor",
        status: "21.5° · 48%",
        readings: { temperature: 21.47, humidity: 48.4 },
        disabled: false,
      }),
    ]);
  });

  it("leads with its temperature, and keeps what else it reads under its name, by measure", () => {
    const [tile] = tilesOf(
      "en",
      [climate("office", "living", 21.47, 48.4)],
      places,
    );

    expect(tile).toMatchObject({
      temperature: "21.5°",
      readingLine: {
        readings: [{ measure: "humidity", text: "48%" }],
        spoken: "Temperature 21.5°, Humidity 48%",
      },
    });
  });

  it("shows temperatures in the home's unit, and only what it reads", () => {
    const [tile] = tilesOf("en", [climate("office", "living", 21.5, null)], {
      ...places,
      home: { ...places.home, temperatureUnit: "fahrenheit" },
    });

    expect(tile?.status).toBe("70.7°");
    expect(tile).toMatchObject({
      temperature: "70.7°",
      readingLine: { readings: [], spoken: "Temperature 70.7°" },
    });
  });

  it("uses German measure names and decimal numbers in its reading line", () => {
    const [tile] = tilesOf(
      "de",
      [
        device("office", "Office sensor", "living", [
          reading("temperature", 21.47),
          reading("humidity", 48.4),
          reading("illuminance", 318),
        ]),
      ],
      places,
    );

    expect(tile).toMatchObject({
      temperature: "21,5°",
      readingLine: {
        readings: [
          { measure: "humidity", text: "48\u00a0%" },
          { measure: "illuminance", text: "320 lx" },
        ],
        spoken:
          "Temperatur 21,5°, Luftfeuchtigkeit 48\u00a0%, Helligkeit 320 lx",
      },
    });
  });

  it("says a sensor error ahead of what it reads well", () => {
    const wrong = (measure: "temperature" | "humidity") => ({
      ...reading(measure, null),
      readingError: true,
    });
    const tiles = (language: "en" | "de") =>
      tilesOf(
        language,
        [
          device("hall", "Hall sensor", "living", [
            wrong("temperature"),
            wrong("humidity"),
            reading("illuminance", 5),
          ]),
          device("attic", "Attic sensor", "living", [
            wrong("temperature"),
            wrong("humidity"),
          ]),
        ],
        places,
      );

    expect(tiles("en").map((tile) => [tile.status, tile.readings])).toEqual([
      ["Sensor error · 5 lx", { illuminance: 5 }],
      ["Sensor error", {}],
    ]);
    expect(tiles("de").map((tile) => tile.status)).toEqual([
      "Sensorfehler · 5 lx",
      "Sensorfehler",
    ]);
    expect(
      tiles("en").map((tile) => [tile.temperature, tile.readingLine]),
    ).toEqual([
      [
        undefined,
        {
          note: "Sensor error",
          readings: [{ measure: "illuminance", text: "5 lx" }],
          spoken: "Sensor error, Light level 5 lx",
        },
      ],
      [
        undefined,
        { note: "Sensor error", readings: [], spoken: "Sensor error" },
      ],
    ]);
    expect(tiles("de").map((tile) => tile.readingLine)).toEqual([
      {
        note: "Sensorfehler",
        readings: [{ measure: "illuminance", text: "5 lx" }],
        spoken: "Sensorfehler, Helligkeit 5 lx",
      },
      { note: "Sensorfehler", readings: [], spoken: "Sensorfehler" },
    ]);
  });

  it("waits for its first reading, and says when it is offline", () => {
    const tiles = tilesOf(
      "en",
      [
        climate("bedroom", "living", null, null),
        climate("hall", "living", 19, 50, "offline"),
      ],
      places,
    );

    expect(tiles.map((tile) => [tile.status, tile.disabled])).toEqual([
      ["Waiting for a reading", false],
      ["Offline", true],
    ]);
    expect(tiles.map((tile) => tile.temperature ?? tile.readingLine)).toEqual([
      undefined,
      undefined,
    ]);
    expect(tiles[1]?.readings).toBeUndefined();
  });

  it("shows a switch's failure on the grouped tile until it responds", () => {
    const fan = plug("fan", false);
    const temperature = reading("temperature", 21.5);
    for (const [sync, status] of [
      ["conflict", "Not responding"],
      ["synced", "21.5°"],
    ] as const) {
      const sensor: DeviceInfo = {
        ...device("sensor", "Temperature sensor", "living", [
          temperature,
          { ...fan, sync },
        ]),
        type: "sensor",
      };
      const grouped = oneTilePerDevice(tilesOf("en", [sensor], places), [
        sensor,
      ]);
      expect(grouped).toHaveLength(1);
      expect(grouped[0]?.tile).toMatchObject({ status, capabilityId: "fan" });
    }
  });

  it("says a sensor and a remote on a battery gone quiet haven't been heard from, not what they read days ago", () => {
    const now = Date.parse("2026-10-31T12:00:00Z");
    const quiet = {
      availability: "unknown" as const,
      lastSeenAt: "2026-10-27T09:10:00Z",
      battery: 6,
    };
    const tiles = tilesOf(
      "en",
      [
        { ...climate("hall", "living", 19, 50), ...quiet },
        { ...remote("button", "Office button", "living"), ...quiet },
      ],
      places,
      new Map(),
      now,
    );

    expect(tiles.map((tile) => [tile.name, tile.status])).toEqual([
      ["hall sensor", "Not heard from"],
      ["Office button", "Not heard from"],
    ]);
    expect(tiles[0]?.readings).toBeUndefined();
  });

  it("is in Environment, after switches and before buttons, on a room's page", () => {
    const devices = [
      climate("office", "living", 21.5, 48),
      device("lamp", "Lamp", "living", [light({ on: false })]),
    ];
    const sections = sectionsOfRoom(
      "en",
      tilesOf("en", devices, places),
      devices,
    );

    expect(sections.map((section) => section.title)).toEqual([
      "Lights",
      "Environment",
    ]);
  });
});

describe("what sensors read", () => {
  it("is each measure's value, or its lowest and highest across them", () => {
    expect(
      readingsText("en", [{ temperature: 21.5, humidity: 48 }], "celsius"),
    ).toBe("21.5° · 48%");
    expect(
      readingsOf(
        "en",
        [
          { temperature: 19.5, humidity: 58 },
          { temperature: 20.2, humidity: 55.4 },
        ],
        "celsius",
      ),
    ).toEqual([
      {
        measure: "temperature",
        text: "19.5\u00a0–\u00a020.2°",
        spoken: "19.5 to 20.2°",
      },
      { measure: "humidity", text: "55\u00a0–\u00a058%", spoken: "55 to 58%" },
    ]);
    expect(readingsText("en", [], "celsius")).toBe("");
  });

  it("leaves out sensors that are offline or have read nothing yet", () => {
    const tiles = tilesOf(
      "en",
      [
        climate("office", "living", 21.5, 48),
        climate("bedroom", "living", null, null),
        climate("hall", "living", 12, 80, "offline"),
      ],
      places,
    );

    expect(sensorReadings(tiles)).toEqual([
      { temperature: 21.5, humidity: 48 },
    ]);
  });
});

describe("light level", () => {
  it("joins a sensor's tile in lux, or is all it says", () => {
    const tiles = tilesOf(
      "en",
      [
        device("office", "Office motion sensor", "living", [
          reading("temperature", 21),
          reading("illuminance", 318),
        ]),
        device("window", "Window sensor", "living", [
          reading("illuminance", 1_064),
        ]),
      ],
      places,
    );

    expect(tiles.map((tile) => tile.status)).toEqual([
      "21° · 320 lx",
      "1,100 lx",
    ]);
    // Light level alone keeps its sun and its words.
    expect(tiles[1]?.temperature).toBeUndefined();
    expect(tiles[1]?.readingLine).toBeUndefined();
  });

  it("ranges across sensors last, and stays out of what Environment ranges", () => {
    const readings = [
      { temperature: 21, humidity: 48, illuminance: 320 },
      { temperature: 19.8, illuminance: 40.4 },
    ];
    expect(readingsOf("en", readings, "celsius").at(-1)).toEqual({
      measure: "illuminance",
      text: "40\u00a0–\u00a0320 lx",
      spoken: "40 to 320 lx",
    });
    expect(readingsText("en", readings, "celsius", climateMeasures)).toBe(
      "19.8\u00a0–\u00a021° · 48%",
    );
  });
});
