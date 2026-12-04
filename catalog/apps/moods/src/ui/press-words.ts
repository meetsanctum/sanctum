import type { DeviceInfo, Places } from "@meetsanctum/app-sdk";
import { list } from "@meetsanctum/ui-sdk";

import type { PressChoice, PressPlace, PressTo } from "../presses/presses.js";
import type { MoodsWords, Said } from "../words";
import type { Mood } from "./mood-draft";
import { lightOptions } from "./press-lights";

// How the Presses page words what a press does: which lights, and what to do
// with them, as options read and as a press's line reads them, from Moods'
// words in the screen's language.

/** What a press can do to its lights: a hold brightens or dims while held, a press steps. */
export function verbsFor(hold: boolean): PressTo[] {
  return hold
    ? [
        "on",
        "toggle",
        "off",
        "brightenWhileHeld",
        "dimWhileHeld",
        "brightenOrDimWhileHeld",
      ]
    : ["on", "toggle", "off", "brighter", "dimmer"];
}

/** What the verbs do that is not plain from their names. */
export function verbsNote(words: MoodsWords, hold: boolean) {
  return hold ? words.holdNote : words.pressNote;
}

export function placeName(
  places: Places | undefined,
  kind: string,
  id: string,
): string | undefined {
  const list =
    kind === "room"
      ? places?.rooms
      : kind === "floor"
        ? places?.floors
        : places?.zones;
  return list?.find((each) => each.id === id)?.name;
}

// Chosen lights by their names: one or two named, more counted.
function chosenNames(
  said: Said,
  lights: readonly { device: string; capability: string }[],
  devices: readonly DeviceInfo[],
) {
  const { language, words } = said;
  if (lights.length > 2) return words.countedLights(lights.length);
  const options = lightOptions(said, devices);
  const names = lights.map(
    (light) =>
      options.find(
        (each) =>
          each.device === light.device && each.capability === light.capability,
      )?.name ?? words.aLight,
  );
  return list(language, names);
}

/** Which lights, as the Which lights row reads it: Office, All lights, Desk lamp. */
export function placeLabel(
  said: Said,
  place: PressPlace,
  places: Places | undefined,
  devices: readonly DeviceInfo[],
) {
  if (place.kind === "home") return said.words.allLights;
  if (place.kind === "lights") return chosenNames(said, place.lights, devices);
  return placeName(places, place.kind, place.id) ?? said.words.itsRoom;
}

// The lights in a line, which a verb follows or comes before: "Office
// lights", "all lights", "Desk lamp and Shelf".
function lightsPhrase(
  said: Said,
  place: PressPlace,
  places: Places | undefined,
  devices: readonly DeviceInfo[],
) {
  const { words } = said;
  if (place.kind === "home") return words.everyLight;
  if (place.kind === "lights") return chosenNames(said, place.lights, devices);
  const name = placeName(places, place.kind, place.id);
  return name === undefined ? words.itsLights : words.placeLights(name);
}

const capitalized = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** What a press does, in a line. */
export function describeChoice(
  said: Said,
  choice: PressChoice | null,
  places: Places | undefined,
  devices: readonly DeviceInfo[],
  moods: readonly Mood[],
) {
  const { words } = said;
  if (choice === null || choice.kind === "nothing") return words.nothing;
  if (choice.kind === "mood") {
    return moods.find((mood) => mood.id === choice.moodId)?.name ?? words.aMood;
  }
  const lights = lightsPhrase(said, choice.place, places, devices);
  return capitalized(words.doing[choice.to](lights));
}

/** What the presses not chosen do, under the list. */
export function defaultsNote(
  words: MoodsWords,
  defaults: { roomId: string; dimmer: boolean } | null,
  places: Places | undefined,
  hasHolds: boolean,
) {
  if (!defaults) return words.defaultsNothing;
  const room = placeName(places, "room", defaults.roomId) ?? null;
  return defaults.dimmer
    ? words.defaultsDimmer(room)
    : words.defaultsSwitch(room, hasHolds);
}
