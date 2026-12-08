import type { SensorMeasure } from "@meetsanctum/app-sdk";
import { number } from "@meetsanctum/app-sdk/words";

// What the home's device tiles say under their names in English, and what
// groups them: a light's or a switch's state, a remote's, a sensor's
// readings, the sections of a room's page and of a category's, and the
// place of the devices in no room.

const percent = (value: number) =>
  number("en", value, { style: "unit", unit: "percent" });

export const en = {
  on: "On",
  off: "Off",
  /** A light or a switch that hasn't said whether it is on. */
  unknown: "Unknown",
  /** A light or a switch that missed the last command. */
  notResponding: "Not responding",
  /** A light that is off, holding a colour for when it turns on. */
  heldColour: "Off · new colour when on",
  /** A light that is off, holding a level for when it turns on: "Off · 40% when on". */
  heldLevel: (level: number) => `Off · ${percent(level)} when on`,
  /** A light's level: "40%". */
  level: (level: number) => percent(level),
  /**
   * A washing machine, a dryer or a dishwasher running a programme, for
   * how long: "Running", "Running · 42 min", "Running · 1 h 12 min".
   */
  running: (minutes: number) =>
    minutes < 1
      ? "Running"
      : minutes < 60
        ? `Running · ${minutes} min`
        : `Running · ${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`,
  /** One that has finished its programme, for 12 hours after. */
  finished: "Finished",
  /** One whose plug is on, and that runs nothing. */
  notRunning: "Not running",
  offline: "Offline",
  /** A device its network no longer has, as after a reset. */
  notPaired: "Not paired",
  /** A remote with no press to show. */
  idle: "Idle",
  /** A remote or sensor on a battery that has gone quiet. */
  quiet: "Not heard from",
  waitingForReading: "Waiting for a reading",
  /**
   * Where a reading would be, while the sensor reports one it can't have,
   * such as a humidity of −2 %: "Sensor error · 5 lx".
   */
  sensorError: "Sensor error",
  /** What each measure is called, as a screen reader says a reading. */
  measures: {
    temperature: "Temperature",
    humidity: "Humidity",
    illuminance: "Light level",
  } satisfies Record<SensorMeasure, string>,
  /** Humidity in whole percent, or its lowest and highest: "48%", "45 – 52%",
   * the dash between no-break spaces so the range never wraps. */
  humidity: (low: number, high: number) =>
    low === high ? `${low}%` : `${low}\u00a0–\u00a0${high}%`,
  /** A reading's range as a screen reader says it: "19.5 to 21.5°". */
  spokenRange: (low: string, high: string) => `${low} to ${high}`,
  /** The place of the devices in no room, wherever it is named. */
  noRoom: "No room",
  /** The section of a room's devices that no category holds. */
  unknownDevices: "Unknown devices",
  /** How many of a category's or a group's are on: "3 on". */
  onCount: (count: number) => `${count} on`,
  /** The types Switches' summary counts, as its tiles name them. */
  switchTypes: { plug: "Plugs", switch: "Switches" },
};
