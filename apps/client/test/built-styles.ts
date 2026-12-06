import { fileURLToPath } from "node:url";
import { build } from "vite";

// The client's styles (src/styles.css), read from the stylesheet the
// production build emits, for the tests of what it builds. The dev server
// serves the CSS as written, but the build's minifier rewrites it: it once
// turned the paths' `animation` shorthand, which had no name, into `none`,
// and built apps showed no knot. It also reorders declarations, which the
// fade's animation timeline depends on.

export type Rule = {
  media: string;
  container: string;
  supports: string;
  isStartingStyle: boolean;
  selectors: string[];
  declarations: string[];
};
export type Animation = {
  name: string;
  duration: string;
  timingFunction: string;
  iterationCount: string;
};

export const initial: Animation = {
  name: "none",
  duration: "0s",
  timingFunction: "ease",
  iterationCount: "1",
};
const longhands = new Map<string, keyof Animation>([
  ["animation-name", "name"],
  ["animation-duration", "duration"],
  ["animation-timing-function", "timingFunction"],
  ["animation-iteration-count", "iterationCount"],
]);
const timingKeywords =
  /^(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$|^(cubic-bezier|steps|linear)\(/;
// The shorthand's other keywords, none of which names an animation.
const otherKeywords =
  /^(none|normal|reverse|alternate|alternate-reverse|forwards|backwards|both|running|paused)$/;

export let rules: Rule[] = [];
export let css = "";

// Builds the stylesheet once per test file, before its first test.
export async function loadBuiltStyles() {
  if (css) return;
  const result = await build({
    root: fileURLToPath(new URL("..", import.meta.url)),
    logLevel: "silent",
    build: { write: false, rollupOptions: { input: "src/styles.css" } },
  });
  const files = [result]
    .flat()
    .flatMap((bundle) => ("output" in bundle ? bundle.output : []));
  const stylesheet = files.find(
    (file) => file.type === "asset" && file.fileName.endsWith(".css"),
  );
  css = stylesheet?.type === "asset" ? String(stylesheet.source) : "";
  rules = stylesheetRules(css);
}

// The declarations for `selector` outside any media query, in the order the
// build wrote them, from the rules under `supports`, by default none, and
// outside starting styles unless requested.
export function declarationsOf(
  selector: string,
  supports = "",
  isStartingStyle = false,
) {
  return rules
    .filter(
      (rule) =>
        rule.selectors.includes(selector) &&
        rule.media === "" &&
        rule.container === "" &&
        rule.supports === supports &&
        rule.isStartingStyle === isStartingStyle,
    )
    .flatMap((rule) =>
      rule.declarations.map((declaration) => {
        const colon = declaration.indexOf(":");
        return [
          declaration.slice(0, colon).trim(),
          normalise(declaration.slice(colon + 1)),
        ] as const;
      }),
    );
}

// What draws under Reduce motion (data-motion on <html>), and what draws
// elsewhere.
export const still = ":where([data-motion=reduced])";
export const moving = ":where(:root:not([data-motion=reduced]))";

// The animation an element gets from its rules, those under `scope` too.
export function animationOf(scope: string, selectors: string[]): Animation {
  const animation = { ...initial };
  for (const selector of selectors) {
    for (const rule of rules) {
      if (
        rule.media !== "" ||
        !(
          rule.selectors.includes(selector) ||
          rule.selectors.includes(`${scope} ${selector}`)
        )
      ) {
        continue;
      }
      for (const declaration of rule.declarations) {
        const colon = declaration.indexOf(":");
        const property = declaration.slice(0, colon).trim();
        const value = normalise(declaration.slice(colon + 1));
        const longhand = longhands.get(property);
        if (property === "animation") {
          Object.assign(animation, shorthand(value));
        } else if (longhand) {
          animation[longhand] = value;
        }
      }
    }
  }
  return animation;
}

// What an `animation` shorthand sets: everything it leaves out goes back
// to its initial value. The first time is the duration, a second the delay.
function shorthand(value: string): Animation {
  const animation = { ...initial };
  let times = 0;
  for (const token of value.match(/[^\s(]+(\([^)]*\))?/g) ?? []) {
    if (/^[\d.]+m?s$/.test(token)) {
      if (times++ === 0) animation.duration = token;
    } else if (token === "infinite" || /^[\d.]+$/.test(token)) {
      animation.iterationCount = token;
    } else if (timingKeywords.test(token)) {
      animation.timingFunction = token;
    } else if (!otherKeywords.test(token)) {
      animation.name = token;
    }
  }
  return animation;
}

// Values as the minifier writes them, whatever it does with spaces and
// leading zeros.
export function normalise(value: string) {
  return value
    .trim()
    .replace(/\s*([(),])\s*/g, "$1")
    .replace(/\b0\./g, ".");
}

// The declaration blocks of a flat, minified stylesheet, including keyframe steps.
function stylesheetRules(stylesheet: string): Rule[] {
  const found: Rule[] = [];
  const open: string[] = [];
  let start = 0;
  for (let i = 0; i < stylesheet.length; i++) {
    if (stylesheet[i] === "{") {
      // A statement such as `@layer a,b;` can come before a prelude.
      open.push(stylesheet.slice(start, i).split(";").at(-1)!.trim());
      start = i + 1;
    } else if (stylesheet[i] === "}") {
      const prelude = open.pop()!;
      const body = stylesheet.slice(start, i);
      start = i + 1;
      if (prelude.startsWith("@")) continue;
      const within = (kind: string) =>
        open
          .filter((at) => at.startsWith(kind))
          .join(" ")
          .replace(/\s/g, "");
      found.push({
        media: within("@media"),
        container: within("@container"),
        supports: within("@supports"),
        isStartingStyle: open.includes("@starting-style"),
        selectors: prelude
          .split(/,(?![^(]*\))/)
          .map((selector) => selector.trim()),
        declarations: body.split(";").filter(Boolean),
      });
    }
  }
  return found;
}
