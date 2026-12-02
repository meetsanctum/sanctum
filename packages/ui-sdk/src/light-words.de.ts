import { number, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./light-words.en";
import { percent as formatPercent } from "./percent";

// What a light's tile, controls and picker say in German.

export const de: Words<typeof en> = {
  on: "Ein",
  off: "Aus",
  offline: "Offline",
  turnOn: "Einschalten",
  turnOff: "Ausschalten",
  level: (percent) => formatPercent("de", percent),
  kelvin: (kelvin) => `${number("de", kelvin)} K`,
  colour: "Farbe",
  white: "Weiß",
  brightness: "Helligkeit",
  power: "Ein/Aus",
  brightnessOf: (name) => `Helligkeit von ${name}`,
  whiteOf: (name) => `Weißton von ${name}`,
  hueOf: (name) => `Farbton von ${name}`,
  saturationOf: (name) => `Sättigung von ${name}`,
  play: (name) => `${name} abspielen`,
  pause: (name) => `${name} pausieren`,
  colours: {
    Red: "Rot",
    Orange: "Orange",
    Yellow: "Gelb",
    Lime: "Limettengrün",
    Green: "Grün",
    Cyan: "Cyan",
    Blue: "Blau",
    Magenta: "Magenta",
  },
  shades: "Abstufungen",
  saturation: (percent) => `${formatPercent("de", percent)} Sättigung`,
  backToColours: "Zurück zu den Farben",
  doneWithShades: "Fertig mit den Abstufungen",
  colourWheel: "Farbrad",
  whiteWheel: "Rad der Weißtöne",
  backToWhites: "Zurück zu den Weißtönen",
  backToShades: "Zurück zu den Abstufungen",
  doneWithWheel: "Fertig mit dem Rad",
};
