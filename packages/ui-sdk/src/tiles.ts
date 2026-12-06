import type {
  DeviceType,
  LightState,
  SensorMeasure,
} from "@meetsanctum/app-sdk";

import type { ContactShownAs } from "./contact-icons";

// The home's lights, switches, remotes, sensors, motion sensors, contact
// sensors, thermostats and media players as tiles, and a tile for a device Sanctum cannot use:
// what a tile shows, which the shell works out from the core's devices and
// an app's page from its own draft, such as a mood's lights. The tiles draw
// it and say what was pressed; they hold no device state.

export type Tile = {
  key: string;
  deviceId: string;
  capabilityId: string;
  /**
   * A remote's tile switches nothing: it shows its latest press. Nor does a
   * sensor's, one for each device, which shows its readings, or a motion
   * sensor's, which says whether it sees motion, or a contact
   * sensor's, which says whether what it sits on is open, or a
   * thermostat's, which says what it is doing and opens its detail, where
   * its target is set: a mistaken tap would heat a room for hours. A media
   * player's opens its detail too, where it plays and pauses. An unknown
   * device's, one for a device with nothing Sanctum can use, says what its
   * driver calls it; its `capabilityId` is empty.
   */
  kind:
    | "light"
    | "switch"
    | "button"
    | "sensor"
    | "thermostat"
    | "motion"
    | "contact"
    | "media"
    | "unknown";
  /** The room it is in, or null when it is in none the home has. */
  roomId: string | null;
  name: string;
  status: string;
  on: boolean;
  /**
   * Frosted glass when off, white when on or just pressed, its own colour
   * for a lit light.
   */
  look: "off" | "on" | "lit";
  /** A light's colour when lit. */
  colour?: string;
  /** Whether it is a light that dims, and its brightness while on. */
  dims: boolean;
  brightness?: number;
  disabled: boolean;
  /**
   * The door or window the household shows a contact sensor as, which its
   * glyph is then; none for one shown as what it is.
   */
  shownAs?: ContactShownAs;
  /** A sensor's readings, in standard units, while it answers. */
  readings?: Partial<Record<SensorMeasure, number>>;
  /** What a sensor measures, whether it answers or not, which its icon says. */
  measures?: SensorMeasure[];
  /**
   * Whether a motion sensor sees motion, and when that last changed (null
   * when the core has not said), while it answers and has said either.
   */
  motion?: { motion: boolean; changedAt: string | null };
  /**
   * Whether a contact sensor is open, and when that last changed (null when
   * the core has not said), while it answers and has said either. Without
   * it nothing is known of the sensor, which is never the same as closed.
   */
  contact?: { open: boolean; changedAt: string | null };
  /**
   * Whether a thermostat calls for heat now, which its temperature shows in
   * Ember, or its flame where it has no temperature to show.
   */
  heating?: boolean;
  /**
   * The temperature a thermostat goes by now ("19.5°"), which its tile
   * shows in place of an icon, in the 40 px a round takes on other tiles.
   */
  temperature?: string;
  /**
   * Whether its status is for screen readers alone: a thermostat's tile
   * shows its temperature and name, and a line under them only when
   * something is wrong.
   */
  statusSpokenOnly?: boolean;
  /**
   * A media player's: whether it is playing, and whether it plays or is
   * paused, when its tile shows the picture of what plays in place of its
   * round, with bars moving over it while it plays. Otherwise the round
   * shows the type the device is shown as.
   */
  media?: {
    playing: boolean;
    showsPicture: boolean;
    /** The picture of what plays, by the key its state names it with. */
    artwork?: string;
    type?: DeviceType;
    /** Whether the subtitle contains a title or app name that can scroll. */
    scrollStatus?: boolean;
    /** What it is doing, for screen readers: "Playing", "Off". */
    playbackDescription?: string;
  };
  /** How many commands to it have failed here, so its tile shows each. */
  failures?: number;
};

export type TileSection = { id: string; title: string; tiles: Tile[] };

// A light's colour on its tile, mixed towards white so Carbon text stays
// readable on it. A light that only dims shows warm white.
const warmWhite = 370; // mireds, about 2,700 K
const towardsWhite = 0.45;

export function lightColour(state: LightState) {
  const rgb =
    state.colorMode === "color" &&
    state.hue !== undefined &&
    state.saturation !== undefined
      ? hueToRgb(state.hue, state.saturation / 100)
      : kelvinToRgb(1_000_000 / (state.colorTemperature ?? warmWhite));
  return hex(rgb, towardsWhite);
}

/** A colour temperature in mireds as its own colour, for a white's swatch. */
export function whiteOf(mireds: number) {
  return hex(kelvinToRgb(1_000_000 / mireds), 0);
}

const hex = (rgb: number[], towards: number) =>
  "#" +
  rgb
    .map((channel) =>
      Math.round(channel + (255 - channel) * towards)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

// A full-brightness colour from its hue and saturation.
function hueToRgb(hue: number, saturation: number) {
  const at = (n: number) => {
    const k = (n + hue / 60) % 6;
    return 255 * (1 - saturation * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return [at(5), at(3), at(1)];
}

// Tanner Helland's approximation of a colour temperature's RGB.
function kelvinToRgb(kelvin: number) {
  const t = kelvin / 100;
  const clamp = (value: number) => Math.max(0, Math.min(255, value));
  const red = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const green =
    t <= 66
      ? 99.4708025861 * Math.log(t) - 161.1195681661
      : 288.1221695283 * (t - 60) ** -0.0755148492;
  const blue =
    t >= 66
      ? 255
      : t <= 19
        ? 0
        : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return [clamp(red), clamp(green), clamp(blue)];
}
