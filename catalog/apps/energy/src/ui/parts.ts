import type { Setup } from "../model";

// The parts of a home Energy tracks, each set up on its own: the heating, and
// one storage, an oil tank or a battery. The setup keeps a single storage, so
// while one is tracked the other is not offered.

export type Part = "heating" | "tank" | "battery";

export function tracked(s: Setup, part: Part) {
  return part === "heating" ? s.distribution !== null : s.storage === part;
}

/** The parts that can still be added beside what is tracked. */
export function addable(s: Setup): Part[] {
  return (["heating", "tank", "battery"] as const).filter((part) =>
    part === "heating" ? !s.distribution : !s.storage,
  );
}

/** The setup without a part, keeping what it stored for adding it again. */
export function without(s: Setup, part: Part): Setup {
  if (part === "heating")
    return { ...s, source: null, distribution: null, flow: null, back: null };
  return s.storage === part ? { ...s, storage: null } : s;
}
