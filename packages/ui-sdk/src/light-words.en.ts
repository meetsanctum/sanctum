import type { LightColourName } from "@meetsanctum/app-sdk";
import { number } from "@meetsanctum/app-sdk/words";

import { percent as formatPercent } from "./percent";

// What a light's tile, controls and picker say in English. A name in them
// is the device's, as the household has it.

export const en = {
  on: "On",
  off: "Off",
  offline: "Offline",
  turnOn: "Turn on",
  turnOff: "Turn off",
  /** A level as its slider and tile say it: 40%. */
  level: (percent: number) => formatPercent("en", percent),
  /** A colour temperature: 2,700 K. */
  kelvin: (kelvin: number) => `${number("en", kelvin)} K`,
  // The controls' pages.
  colour: "Colour",
  white: "White",
  brightness: "Brightness",
  power: "Power",
  // Its sliders, for a screen reader.
  brightnessOf: (name: string) => `${name} brightness`,
  whiteOf: (name: string) => `${name} white`,
  hueOf: (name: string) => `${name} hue`,
  saturationOf: (name: string) => `${name} saturation`,
  // A media player's round icon.
  play: (name: string) => `Play ${name}`,
  pause: (name: string) => `Pause ${name}`,
  // The picker's rings.
  colours: {
    Red: "Red",
    Orange: "Orange",
    Yellow: "Yellow",
    Lime: "Lime",
    Green: "Green",
    Cyan: "Cyan",
    Blue: "Blue",
    Magenta: "Magenta",
  } satisfies Record<LightColourName, string>,
  shades: "Shades",
  saturation: (percent: number) => `${formatPercent("en", percent)} saturation`,
  backToColours: "Back to colours",
  doneWithShades: "Done with shades",
  colourWheel: "Colour wheel",
  whiteWheel: "White wheel",
  backToWhites: "Back to whites",
  backToShades: "Back to shades",
  doneWithWheel: "Done with the wheel",
};
