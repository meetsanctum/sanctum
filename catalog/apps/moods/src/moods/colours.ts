import type { TileColour } from "@meetsanctum/app-sdk";

import type { Light } from "../targets.js";
import {
  captureLight,
  keyOf,
  lightKey,
  type MoodLightState,
} from "./light-states.js";
import { lightsOf } from "./smart.js";
import type { Mood } from "./store.js";

// The colours a mood's tile glows in: those its lights take when it runs,
// so nobody picks them. Moods' entities and its pages share it, so it
// imports only what runs on a page too.

/** A tile shows four colours at most, one from each corner. */
const most = 4;
/** A mood is faint when every light it turns on is at this or less. */
const dimAt = 20;
/** A light that only dims shows warm white, about 2,700 K, as its tile does. */
const warmWhite = 370;

// Colours this close look alike on a tile, so they count as one: three
// slightly different greens are one green.
const alikeHue = 20;
const alikeSaturation = 15;
const alikeKelvin = 500;

const colourOf = (state: Extract<MoodLightState, { on: true }>): TileColour =>
  state.hue !== undefined && state.saturation !== undefined
    ? { hue: state.hue, saturation: state.saturation }
    : { colorTemperature: state.colorTemperature ?? warmWhite };

function isAlike(a: TileColour, b: TileColour) {
  if ("hue" in a && "hue" in b) {
    const apart = Math.abs(a.hue - b.hue) % 360;
    return (
      Math.min(apart, 360 - apart) <= alikeHue &&
      Math.abs(a.saturation - b.saturation) <= alikeSaturation
    );
  }
  if ("colorTemperature" in a && "colorTemperature" in b) {
    const kelvin = (mireds: number) => 1_000_000 / mireds;
    return (
      Math.abs(kelvin(a.colorTemperature) - kelvin(b.colorTemperature)) <=
      alikeKelvin
    );
  }
  return false;
}

/**
 * A mood's colours from its lights' states, in their order: each light it
 * turns on gives one, alike ones count as one, the colour on the most lights
 * comes first (the earlier on a tie) and four at most show. Lights it turns
 * off give none, so a mood that turns every light off has no colours. It is
 * dim when every light it turns on is at 20% or less.
 */
export function moodColours(states: readonly MoodLightState[]): {
  colours?: TileColour[];
  dim?: boolean;
} {
  const on = states.filter(
    (state): state is Extract<MoodLightState, { on: true }> => state.on,
  );
  if (on.length === 0) return {};
  const groups: { colour: TileColour; lights: number }[] = [];
  for (const state of on) {
    const colour = colourOf(state);
    const group = groups.find((each) => isAlike(each.colour, colour));
    if (group) group.lights += 1;
    else groups.push({ colour, lights: 1 });
  }
  // A stable sort keeps the earlier colour first on a tie.
  const colours = groups
    .sort((a, b) => b.lights - a.lights)
    .slice(0, most)
    .map((group) => group.colour);
  const dim = on.every((state) => (state.brightness ?? 100) <= dimAt);
  return dim ? { colours, dim } : { colours };
}

/**
 * A mood's colours from the lights it sets in its room: every light there,
 * offline ones too, so a light that drops out for a moment leaves its tile
 * as it is, and none it lists that has left the room.
 */
export function coloursOf(mood: Mood, room: readonly Light[]) {
  const present = new Map(room.map((light) => [keyOf(light), light]));
  return moodColours(
    lightsOf(mood, room).flatMap((light) => {
      const target = present.get(lightKey(light.device, light.capability));
      if (!target) return [];
      const { state } = light;
      if (
        !state.on ||
        state.colorTemperature !== undefined ||
        (state.hue !== undefined && state.saturation !== undefined)
      ) {
        return [state];
      }
      // Turning a light on without a colour keeps its colour, even from off.
      const retained = captureLight({
        ...target.capability,
        state: { ...target.capability.state, on: true },
      });
      return [{ ...state, ...(retained.on ? colourOf(retained) : {}) }];
    }),
  );
}
