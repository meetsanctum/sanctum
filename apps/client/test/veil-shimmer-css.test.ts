import { beforeAll, expect, it } from "vitest";

import {
  animationOf,
  css,
  declarationsOf,
  loadBuiltStyles,
  moving,
  still,
} from "./built-styles";

// The veil's band of light in the built stylesheet: both halves cross in
// step, and neither draws under Reduce motion or Reduce effects.

beforeAll(loadBuiltStyles, 30_000);

it.each([
  [".veil-shimmer", "veil-shimmer-window"],
  [".veil-shimmer>span", "veil-shimmer-title"],
])("animates %s with a matching 2.5 s linear cycle", (selector, name) => {
  expect(animationOf(moving, [selector!])).toEqual({
    name,
    duration: "2.5s",
    timingFunction: "linear",
    iterationCount: "infinite",
  });
  expect(animationOf(still, [selector!]).name).toBe("none");
  expect(css).toContain(`@keyframes ${name}{`);
});
it.each(["motion", "effects"])(
  "hides the shimmer under reduced %s",
  (setting) => {
    expect(
      declarationsOf(`[data-${setting}=reduced] .veil-shimmer`),
    ).toContainEqual(["display", "none"]);
  },
);
