import { act } from "react";
import { vi } from "vitest";

import { followLanguage } from "../src/language";

// The German smoke test's harness: screens in German, as a development
// build shows them for `?language=de`, and what German breaks on a page
// that renders. Wording is each words module's own tests' to check; this
// finds a page that throws in German, and words that come out empty or as
// a value's leftovers, such as an entry a language lacks read as undefined.

/** Selects German for the screens until the returned stop is called. */
export async function screensInGerman(): Promise<() => void> {
  const before = window.location.href;
  window.history.replaceState(null, "", "?language=de");
  let stop = () => {};
  await act(async () => {
    stop = followLanguage(window, true);
  });
  return () => {
    stop();
    window.history.replaceState(null, "", before);
  };
}

// What is named by its text: a heading, a control, a label or a cell.
const named = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "[role=heading]",
  "button",
  "a[href]",
  "label",
  "legend",
  "option",
  "th",
  "[role=tab]",
  "[role=menuitem]",
  "[role=option]",
].join(",");

// What text never says, but a value or a missing entry put in it does.
const leftovers = /\b(undefined|NaN|null)\b|\[object Object\]/;

const describe = (element: Element) =>
  element.outerHTML.slice(0, 120).replace(/\s+/g, " ");

/**
 * The problems German shows in what's rendered under an element: words
 * that are empty where words belong, and leftovers of values in its text
 * or its labels.
 */
export function germanProblems(root: Element): string[] {
  const problems: string[] = [];
  for (const element of root.querySelectorAll(named)) {
    const text = element.textContent?.trim() ?? "";
    const labelled =
      element.getAttribute("aria-label")?.trim() ||
      element.hasAttribute("aria-labelledby");
    if (!text && !labelled) problems.push(`no words: ${describe(element)}`);
  }
  for (const element of root.querySelectorAll("*")) {
    for (const attribute of ["aria-label", "placeholder", "title"]) {
      const value = element.getAttribute(attribute);
      if (value === null) continue;
      if (!value.trim() || leftovers.test(value)) {
        problems.push(`${attribute} “${value}”: ${describe(element)}`);
      }
    }
  }
  const walker = root.ownerDocument.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    if (leftovers.test(text)) {
      problems.push(`text “${text.trim()}”: ${describe(node.parentElement!)}`);
    }
  }
  return problems;
}

/**
 * Collects what React and the pages report as errors while a page renders,
 * such as a render that threw, until the returned stop is called.
 */
export function watchErrors() {
  const errors: string[] = [];
  const spy = vi.spyOn(console, "error").mockImplementation((...args) => {
    errors.push(args.map(String).join(" ").slice(0, 300));
  });
  return { errors, stop: () => spy.mockRestore() };
}
