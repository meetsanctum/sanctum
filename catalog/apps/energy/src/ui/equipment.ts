import type { Binding, Setup } from "../model";
import { energyWords } from "../words";

export const key = (part: Binding) =>
  JSON.stringify([part.device, part.capability]);

// Existing setups store the translated section title or type as the default.
// Recognise both home languages even when the screen uses the other one.
export function customName(
  name: string,
  section: "source" | "distribution" | "tank" | "battery",
  type: Setup["source"] | Setup["distribution"] | Setup["storage"],
) {
  return Object.values(energyWords).some(
    (words) => name === words[section] || (type && name === words[type]),
  )
    ? ""
    : name;
}
