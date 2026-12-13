import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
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

function classLists(path: string, source: string): string[][] {
  const lists: string[] = [];
  if (path.endsWith(".css")) {
    for (const [, classes] of source.matchAll(/@apply\s+([^;{}]+)/g)) {
      lists.push(classes!);
    }
  } else {
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node)) {
        lists.push(node.text);
      } else if (ts.isTemplateExpression(node)) {
        lists.push(
          [
            node.head.text,
            ...node.templateSpans.map((span) => span.literal.text),
          ].join("${…}"),
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest));
  }
  return lists.map((list) => list.trim().split(/\s+/));
}

function stillUnderReduceMotion(token: string, classes: string[]) {
  const variants = parts(token).slice(0, -1);
  if (variants.includes("motion-safe")) return true;
  return classes.some((other) => {
    const split = parts(other);
    const otherVariants = split.slice(0, -1);
    return (
      split.at(-1) === "animate-none" &&
      otherVariants.includes("motion-reduce") &&
      otherVariants.every(
        (variant) => variant === "motion-reduce" || variants.includes(variant),
      )
    );
  });
}

it("guards each zoom, slide or spin under Reduce motion", () => {
  let checked = 0;
  const found = sources().flatMap((path) => {
    const source = readFileSync(join(root, path), "utf8");
    return classLists(path, source).flatMap((classes) =>
      classes
        .filter((token) => moving.test(parts(token).at(-1) ?? ""))
        .filter((token) => {
          checked += 1;
          return !stillUnderReduceMotion(token, classes);
        })
        .map((token) => `${path}: ${token}`),
    );
  });
  expect(checked).toBeGreaterThan(0);
  expect(found).toEqual([]);
});

// The shell's overlays follow one rule: each fades in and out with Reduce
// motion on or off, and moves as well only with it off.
it.each([
  ["apps/client", "dropdown-menu", "dropdown-menu-content"],
  ["apps/client", "dropdown-menu", "dropdown-menu-sub-content"],
  ["packages/ui-sdk", "popover", "popover-content"],
  ["apps/client", "dialog", "dialog-content"],
])(
  "%s's %s's %s always fades and moves only with Reduce motion off",
  (dir, file, slot) => {
    const source = readFileSync(
      join(root, `${dir}/src/components/ui/${file}.tsx`),
      "utf8",
    );
    const [, className = ""] =
      source.match(
        new RegExp(`data-slot="${slot}"[^>]*?className=\\{cn\\(\\s*"([^"]*)"`),
      ) ?? [];
    const classes = className.split(/\s+/);
    expect(classes).toEqual(
      expect.arrayContaining([
        "data-open:animate-in",
        "data-open:fade-in-0",
        "data-closed:animate-out",
        "data-closed:fade-out-0",
      ]),
    );
    const movers = classes.filter((token) =>
      moving.test(parts(token).at(-1) ?? ""),
    );
    expect(movers.length).toBeGreaterThan(0);
    expect(
      movers.filter((token) => !parts(token).includes("motion-safe")),
    ).toEqual([]);
  },
);
