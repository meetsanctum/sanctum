import type { Language, TemperatureUnit } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { Tile } from "@meetsanctum/ui-sdk";

import { placeContacts } from "./contact";
import { roomLineMotion } from "./motion";
import { roomLineReadings, type Reading } from "./readings";
import { roomLineThermostat } from "./thermostat";
import { thermostatWords } from "./thermostat-words";

// A room's line, under its name on Home and at the end of its page's top
// bar (room-line-view.tsx): only what is worth a glance now. Its temperature
// comes first on Home and last in the top bar. It opens its thermostat where
// it has one and turns Ember with a flame while that heats, Sky with a
// snowflake while it cools. The rest, in order: its motion while there is
// and for ten minutes after; its doors and windows while one is open; its
// humidity while it is below 30% or above 60%. Without a temperature reading,
// its thermostat's activity and target take its place. Never its light level
// or what is closed: the room's tiles and its categories say those. A room
// with nothing of these has no line.

/** A room's open contact sensors, as its line says them. */
export type PlaceContact = NonNullable<ReturnType<typeof placeContacts>>;

export type RoomLine = {
  /**
   * Its temperature: its sensors', else its thermostat's own, else what
   * the thermostat is doing ("Heating to 21°"); and as a screen reader
   * says it.
   */
  temperature: { text: string; spoken: string } | null;
  /** The thermostat its temperature opens, named for a screen reader with what it shows. */
  thermostat: {
    tile: Tile;
    action: "heating" | "cooling" | null;
    label: string;
  } | null;
  motion: ReturnType<typeof roomLineMotion>;
  contact: PlaceContact | null;
  humidity: Reading | null;
};

export function roomLine(
  language: Language,
  clock: HomeClock,
  tiles: readonly Tile[],
  unit: TemperatureUnit,
  now: number,
): RoomLine | null {
  const read = roomLineReadings(language, tiles, unit);
  const own = roomLineThermostat(language, tiles);
  const shown = read.temperature?.text ?? own?.current ?? null;
  const temperature =
    shown !== null
      ? { text: shown, spoken: read.temperature?.spoken ?? shown }
      : own
        ? { text: own.doing, spoken: own.doing }
        : null;
  const thermostat = own && {
    tile: own.tile,
    action: own.action,
    label: thermostatWords[language].roomLineLabel(
      own.tile.name,
      shown === null ? null : temperature!.spoken,
      own.doing,
    ),
  };
  const line = {
    temperature,
    thermostat,
    motion: roomLineMotion(clock, tiles, now),
    contact: placeContacts(language, tiles),
    humidity: read.humidity ?? null,
  };
  return line.temperature || line.motion || line.contact || line.humidity
    ? line
    : null;
}
