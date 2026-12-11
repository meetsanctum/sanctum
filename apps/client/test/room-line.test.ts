import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { DeviceInfo, ThermostatState } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { tilesOf } from "../src/device-tiles";
import { roomLine } from "../src/room-line";
import {
  climate,
  device,
  motionCapability,
  places,
  reading,
  thermostat,
} from "./device-tiles-fixtures";
import { contactSensor } from "./place-pages-fixtures";

// A room's line (room-line.ts): only what is worth a glance now, in this
// order: the temperature, motion for ten minutes after, what is open and
// humidity outside 30 to 60%.

const minute = 60_000;
const now = new Date(2026, 9, 31, 15, 0).getTime();
const ago = (ms: number) => new Date(now - ms).toISOString();

const heating: ThermostatState = {
  mode: "heat",
  temperature: 18.5,
  heatTarget: 22,
  coolTarget: null,
  action: "heating",
};
const holding: ThermostatState = {
  ...heating,
  heatTarget: 20,
  action: "idle",
};

const motion = (id: string, seen: boolean, since: string | null) =>
  device(id, `${id} motion`, "living", [motionCapability(seen, since)]);

function lineOf(devices: DeviceInfo[], language: "en" | "de" = "en") {
  const tiles = tilesOf(language, devices, places, new Map(), now);
  return roomLine(
    language,
    homeClock({ language }),
    tiles.filter((tile) => tile.roomId === "living"),
    "celsius",
    now,
  );
}

// The line as words, in its order, as a glance reads it.
function said(devices: DeviceInfo[], language: "en" | "de" = "en") {
  const line = lineOf(devices, language);
  if (!line) return null;
  return [
    line.temperature?.text,
    line.motion?.text,
    line.contact?.text,
    line.humidity?.text,
  ].filter((each) => each !== undefined);
}

describe("a room's line", () => {
  it("is only its temperature while nothing else is worth a glance", () => {
    expect(
      said([
        climate("desk", "living", 19.1, 55),
        device("lux", "Lux", "living", [reading("illuminance", 6)]),
        contactSensor("window", "Window", "living", false),
        motion("hall", false, ago(33 * minute)),
      ]),
    ).toEqual(["19.1°"]);
  });

  it("has none where nothing is worth a glance", () => {
    expect(
      lineOf([contactSensor("door", "Front door", "living", false)]),
    ).toBeNull();
    expect(lineOf([])).toBeNull();
  });

  it("says motion while there is and for ten minutes after", () => {
    expect(said([motion("hall", true, ago(minute))])).toEqual(["Now"]);
    expect(lineOf([motion("hall", true, ago(minute))])?.motion?.now).toBe(true);
    expect(said([motion("hall", false, ago(20_000))])).toEqual(["1 min ago"]);
    expect(said([motion("hall", false, ago(4 * minute))])).toEqual([
      "4 min ago",
    ]);
    expect(said([motion("hall", false, ago(10 * minute + 59_000))])).toEqual([
      "10 min ago",
    ]);
    expect(said([motion("hall", false, ago(11 * minute))])).toBeNull();
    expect(said([motion("hall", false, null)])).toBeNull();
  });

  it("says what is open while it is", () => {
    expect(
      said([
        climate("desk", "living", 16.2, 50),
        contactSensor("window", "Window", "living", true),
      ]),
    ).toEqual(["16.2°", "1 open"]);
  });

  it("says humidity only below 30% or above 60%", () => {
    const humid = (value: number) =>
      said([climate("desk", "living", 22, value)]);
    expect(humid(30)).toEqual(["22°"]);
    expect(humid(60)).toEqual(["22°"]);
    expect(humid(29)).toEqual(["22°", "29%"]);
    expect(humid(66)).toEqual(["22°", "66%"]);
    expect(humid(29.4)).toEqual(["22°", "29%"]);
    expect(humid(29.6)).toEqual(["22°"]);
    expect(humid(60.4)).toEqual(["22°"]);
    expect(humid(60.6)).toEqual(["22°", "61%"]);
    // Across sensors it is their range, once either is outside.
    expect(
      said([
        climate("desk", "living", 22, 58),
        climate("shelf", "living", 22, 64),
      ]),
    ).toEqual(["22°", "58\u00a0–\u00a064%"]);
  });

  it("puts it all in order: temperature, motion, what is open, humidity", () => {
    expect(
      said([
        climate("desk", "living", 16.2, 64),
        contactSensor("window", "Window", "living", true),
        motion("hall", true, ago(minute)),
        thermostat("t", "Radiator", "living", heating),
      ]),
    ).toEqual(["16.2°", "Now", "1 open", "64%"]);
  });
});

describe("a room's line with a thermostat", () => {
  it("opens it from the room's temperature, which heats in Ember", () => {
    const line = lineOf([
      climate("desk", "living", 17.1, 50),
      thermostat("t", "Radiator", "living", heating),
    ])!;
    expect(line.temperature?.text).toBe("17.1°");
    expect(line.thermostat).toMatchObject({
      action: "heating",
      label: "Radiator, 17.1°, Heating to 22°",
    });
    expect(line.thermostat?.tile.name).toBe("Radiator");
  });

  it("opens one that isn't heating too, as plain as any other figure", () => {
    expect(
      lineOf([
        climate("desk", "living", 20.6, 50),
        thermostat("t", "Radiator", "living", holding),
      ])?.thermostat,
    ).toMatchObject({ action: null, label: "Radiator, 20.6°, Set to 20°" });
  });

  it("opens the first that heats, else the first by name", () => {
    const opened = (devices: DeviceInfo[]) =>
      lineOf([climate("desk", "living", 19, 50), ...devices])?.thermostat?.tile
        .name;
    expect(
      opened([
        thermostat("a", "Attic Valve", "living", holding),
        thermostat("b", "Radiator", "living", heating),
      ]),
    ).toBe("Radiator");
    expect(
      opened([
        thermostat("b", "Radiator", "living", holding),
        thermostat("a", "Attic Valve", "living", holding),
      ]),
    ).toBe("Attic Valve");
    expect(
      opened([thermostat("a", "Attic Valve", "living", heating, "offline")]),
    ).toBeUndefined();
  });

  it("takes the thermostat's temperature where no sensor reads one", () => {
    const line = lineOf([thermostat("t", "Radiator", "living", heating)])!;
    expect(line.temperature?.text).toBe("18.5°");
    expect(line.thermostat?.label).toBe("Radiator, 18.5°, Heating to 22°");
  });

  it("says what it is doing where nothing reads a temperature", () => {
    const line = lineOf([
      thermostat("t", "Radiator", "living", { ...heating, temperature: null }),
    ])!;
    expect(line.temperature?.text).toBe("Heating to 22°");
    expect(line.thermostat?.label).toBe("Radiator, Heating to 22°");
  });

  it("says it in German", () => {
    expect(
      lineOf(
        [
          climate("desk", "living", 17.1, 50),
          thermostat("t", "Heizkörper", "living", heating),
        ],
        "de",
      )?.thermostat?.label,
    ).toBe("Heizkörper, 17,1°, Heizt auf 22°");
    expect(said([motion("hall", true, ago(minute))], "de")).toEqual(["Jetzt"]);
    expect(said([motion("hall", false, ago(4 * minute))], "de")).toEqual([
      "Vor 4 Min.",
    ]);
  });
});

describe("a room's line with a sensor left out of its summaries", () => {
  const pipe = (temperature: number, humidity: number | null = null) => ({
    ...climate("pipe", "living", temperature, humidity),
    inRoomSummaries: false as const,
  });

  it("leaves out what the sensor reads", () => {
    expect(said([climate("desk", "living", 19.1, 55), pipe(31, 80)])).toEqual([
      "19.1°",
    ]);
  });

  it("has no temperature of the sensor's alone", () => {
    expect(lineOf([pipe(31)])).toBeNull();
  });

  it("falls back to the thermostat's own temperature", () => {
    expect(
      lineOf([pipe(31), thermostat("t", "Radiator", "living", heating)])
        ?.temperature?.text,
    ).toBe("18.5°");
  });

  it("leaves out a combined sensor and thermostat's temperature, keeping its activity and controls", () => {
    const combined = thermostat("t", "Wall Display", "living", heating);
    combined.capabilities.push(reading("temperature", 18.5));
    expect(lineOf([combined])?.temperature?.text).toBe("18.5°");

    const line = lineOf([{ ...combined, inRoomSummaries: false }])!;
    expect(line.temperature?.text).toBe("Heating to 22°");
    expect(line.thermostat).toMatchObject({
      action: "heating",
      label: "Wall Display, Heating to 22°",
      tile: {
        deviceId: "t",
        disabled: false,
        temperature: "18.5°",
        thermostat: { current: "18.5°" },
      },
    });
    expect(
      lineOf([
        climate("desk", "living", 19.1, 55),
        {
          ...combined,
          inRoomSummaries: false,
        },
      ])?.temperature?.text,
    ).toBe("19.1°");
  });
});
