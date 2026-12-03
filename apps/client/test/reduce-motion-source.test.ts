import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

// Reduce motion reaches every part through data-motion on <html>: the
// theme's `motion-reduce:` and `motion-safe:`, CSS under
// [data-motion="reduced"], and useReducedMotion or isMotionReduced in
// script. The shell sets it from the client's own switch alone, so a part
// that read the system's reduced motion itself would stay still on a
// device with Reduce motion off. The frame runtime reads it only for a
// shell that doesn't say.

const root = fileURLToPath(new URL("../../..", import.meta.url));
const readers = ["packages/ui-sdk/src/frame/runtime.tsx"];

function sources() {
  const catalog = readdirSync(join(root, "catalog/apps")).map(
    (app) => `catalog/apps/${app}/src`,
  );
  return ["apps/client/src", "packages/ui-sdk/src", ...catalog].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter((path) => /\.(tsx?|css)$/.test(path))
      .map((path) => join(dir, path)),
  );
}

it("reads the system's reduced motion only where it becomes data-motion", () => {
  const found = sources().filter((path) =>
    readFileSync(join(root, path), "utf8").includes("prefers-reduced-motion"),
  );
  expect(found.sort()).toEqual(readers);
});

// Under Reduce motion a menu, popover or dialog appears and goes in place:
// its fade stays, as a cross-fade moves nothing, but the zoom, slide or
// spin it enters and leaves with doesn't. Each such utility of
// tw-animate-css is drawn only under `motion-safe:`, or the part's class
// list drops its animation under `motion-reduce:` (`animate-none`) for the
// same state.
const moving = /^(zoom-(in|out)|spin-(in|out)|slide-(in-from|out-to))(-|$)/;

// A class's variants and utility, split on the colons outside brackets.
function parts(token: string) {
  const found: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of token) {
    if (char === "[" || char === "(") depth += 1;
    if (char === "]" || char === ")") depth -= 1;
    if (char === ":" && depth === 0) {
      found.push(current);
      current = "";
    } else current += char;
  }
  return [...found, current];
}

function stillUnderReduceMotion(token: string, source: string) {
  const variants = parts(token).slice(0, -1);
  if (variants.includes("motion-safe")) return true;
  const lists = (source.match(/"[^"\n]*"|`[^`]*`/g) ?? [])
    .map((literal) => literal.slice(1, -1).split(/\s+/))
    .filter((classes) => classes.includes(token));
  return lists.some((classes) =>
    classes.some((other) => {
      const split = parts(other);
      const otherVariants = split.slice(0, -1);
      return (
        split.at(-1) === "animate-none" &&
        otherVariants.includes("motion-reduce") &&
        otherVariants.every(
          (variant) =>
            variant === "motion-reduce" || variants.includes(variant),
        )
      );
    }),
  );
}

it("enters and leaves with a zoom, slide or spin only under motion-safe", () => {
  let checked = 0;
  const found = sources().flatMap((path) => {
    const source = readFileSync(join(root, path), "utf8");
    return source
      .split(/[\s"'`]+/)
      .filter((token) => moving.test(parts(token).at(-1) ?? ""))
      .filter((token) => {
        checked += 1;
        return !stillUnderReduceMotion(token, source);
      })
      .map((token) => `${path}: ${token}`);
  });
  expect(checked).toBeGreaterThan(0);
  expect(found).toEqual([]);
});
