import type { Setup } from "../model";

// The parts of a home Energy tracks, each set up on its own: the heating,
// an oil tank and a battery.

export type Part = "heating" | "tank" | "battery";

/** The parts that can still be added beside what is tracked. */
export function addable(s: Setup): Part[] {
  return (["heating", "tank", "battery"] as const).filter((part) =>
    part === "heating" ? !s.distribution : !s[part],
  );
}

/** The setup without a part, keeping what it stored for adding it again. */
export function without(s: Setup, part: Part): Setup {
  if (part === "heating")
    return { ...s, source: null, distribution: null, flow: null, back: null };
  return { ...s, [part]: false };
}
