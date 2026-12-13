import type {
  DeviceType,
  LightCommand,
  LightState,
  SensorMeasure,
  TileColour,
} from "@meetsanctum/app-sdk";

import type { LucideProps } from "lucide-react";
import type { ComponentType } from "react";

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
   * False for a sensor the household left out of its room's and the home's
   * summaries, as one on a heating pipe: its tile still shows its readings.
   */
  inRoomSummaries?: false;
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
   * Whether a thermostat heats or cools now, which its temperature shows in
   * the side's colour, or its icon where it has no temperature to show.
   */
  action?: "heating" | "cooling";
  /**
   * The temperature a thermostat goes by now ("19.5°"), or a sensor reads,
   * which its tile shows in place of an icon, in the 40 px a round takes on
   * other tiles.
   */
  temperature?: string;
  /**
   * What a sensor's line under its name shows in place of its status: what
   * is wrong, such as "Sensor error", then each reading but the temperature
   * it leads with after its measure's icon ("48%", "320 lx"). Screen
   * readers hear `spoken`, each reading by its measure's name.
   */
  readingLine?: {
    note?: string;
    readings: { measure: SensorMeasure; text: string }[];
    spoken: string;
  };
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
  /**
   * A switch's device's own icon, where what it is has one, as an
   * appliance's: a fan's, in place of a plug's. It may draw its parts in
   * layers, which move while the tile is on (`data-look="on"`).
   */
  icon?: ComponentType<LucideProps>;
  /**
   * Whether a switch's tile opens its device's page rather than switching
   * it, for what a tap must not turn off, as a washing machine mid-cycle or
   * a fridge: it shows its icon alone, with no round.
   */
  opensPage?: true;
  /**
   * Whether it is shown faded, as an offline tile is, while it still opens
   * its page: what must stay on, as a fridge, while it is off.
   */
  faded?: true;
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

// A section's tile, such as a mood's, glows in the colours the room's lights
// take when it is pressed: each colour from a corner, most lights' first top
// left, then bottom right, top right and bottom left; a single colour from
// the first two. The colours lie faintly on dark glass under White names.
// While it shows, it is White as every active tile is.
const corners = ["0% 0%", "100% 100%", "100% 0%", "0% 100%"];
// The glass a glowing tile is, under its colours: Carbon at 36%.
const glass = { rgb: [0x22, 0x23, 0x26], alpha: 0.36 };
// The lightest point of the dashboard's background, the bronze's highlight,
// where White on a colour is hardest to read.
const lightest = [0x6e, 0x5b, 0x43];
const strongest = 0.3;
const strongestDim = 0.18;
const readable = 4.6;

/** A tile colour as RGB at full brightness. */
export function rgbOfTileColour(colour: TileColour) {
  return "hue" in colour
    ? hueToRgb(colour.hue, colour.saturation / 100)
    : kelvinToRgb(1_000_000 / colour.colorTemperature);
}

const over = (top: number[], alpha: number, under: number[]) =>
  top.map((channel, index) => channel * alpha + under[index]! * (1 - alpha));

const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

/** The contrast ratio of two colours, as WCAG works it out. */
function contrastOf(a: number[], b: number[]) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/**
 * How strongly a colour lies on a tile that isn't showing: at most 30%, 18%
 * when faint, and less for a light colour, so White on it stays readable
 * over the dashboard's lightest point.
 */
function glowStrength(rgb: number[], dim = false) {
  const under = over(glass.rgb, glass.alpha, lightest);
  let alpha = dim ? strongestDim : strongest;
  while (
    alpha > 0.1 &&
    contrastOf([255, 255, 255], over(rgb, alpha, under)) < readable
  ) {
    alpha = Math.round((alpha - 0.01) * 100) / 100;
  }
  return alpha;
}

const css = (rgb: number[], alpha: number) =>
  `rgb(${rgb.map((channel) => Math.round(channel)).join(" ")} / ${Math.round(alpha * 100)}%)`;

/**
 * A glowing tile's colours, as layers of background that lie on the tile's
 * glass. None for a tile without colours, which is plain glass.
 */
export function glowOf(
  colours: readonly TileColour[] | undefined,
  dim = false,
): string | null {
  if (!colours?.length) return null;
  const rgbs = colours.slice(0, corners.length).map(rgbOfTileColour);
  const shown = rgbs.length === 1 ? [rgbs[0]!, rgbs[0]!] : rgbs;
  return shown
    .map(
      (rgb, index) =>
        `radial-gradient(90% 140% at ${corners[index]}, ${css(rgb, glowStrength(rgb, dim))} 0%, transparent 70%)`,
    )
    .join(", ");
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

/**
 * Apply a light control to a draft. Zero switches it off, remembering the
 * last level for when it comes back on. Picking a colour replaces white
 * and vice versa, without changing the level.
 */
export function editLightState(
  state: LightState,
  command: LightCommand,
): LightState {
  const { on, brightness, hue, saturation, colorTemperature } = command;
  const level = brightness || state.brightness;
  const colour =
    hue !== undefined
      ? { colorMode: "color" as const, hue, saturation }
      : colorTemperature !== undefined
        ? { colorMode: "temperature" as const, colorTemperature }
        : state;
  return {
    ...colour,
    on: on ?? (brightness === undefined ? state.on : brightness > 0),
    ...(level === undefined ? {} : { brightness: level }),
  };
}
