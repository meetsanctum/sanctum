import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import {
  isWordsModule,
  root,
  screenSources,
  wordsIn,
  wordsInText,
} from "./copy-source";

// The words the screens show live in words modules, so each language can
// word them (apps/client/src/language.tsx, ui-sdk's useWords). The files
// that still write their own are listed in copy-outside-words.json, and the
// list only shrinks: a new file with words of its own fails here, and so
// does a listed file that no longer has any, until it leaves the list.

const listed = new Set<string>(
  JSON.parse(
    readFileSync(
      join(root, "apps/client/test/copy-outside-words.json"),
      "utf8",
    ),
  ),
);
const sources = screenSources();
const withWords = new Map(
  sources
    .map((path) => [path, wordsIn(path)] as const)
    .filter(([, words]) => words.length > 0),
);

it("keeps the words of every new screen in a words module", () => {
  const unlisted = [...withWords]
    .filter(([path]) => !listed.has(path))
    .map(([path, words]) => `${path}: “${words[0]}”`);
  expect(unlisted).toEqual([]);
});

it("lists only files that still write words of their own", () => {
  const done = [...listed].filter((path) => !withWords.has(path));
  expect(done).toEqual([]);
});

it("takes as words what a screen shows, not its code, errors or logs", () => {
  const text = [
    "export const Card = () => (",
    '  <section className="flex items-center" aria-label="Office lights">',
    "    <h2>Lights</h2>",
    '    <Button label="Turn off">{count}</Button>',
    "  </section>",
    ");",
    "const line = (room: string) => `Lights in ${room} are on`;",
    'const key = event.key === "Escape";',
    'throw new Error("This page has no lights");',
    'console.warn("Lights didn\'t answer");',
    "class LightsError extends Error {",
    "  constructor(code: string) {",
    "    super(`The lights answered ${code}`);",
    "  }",
    "}",
  ].join("\n");
  expect(wordsInText("card.tsx", text)).toEqual([
    "Office lights",
    "Lights",
    "Turn off",
    "Lights in … are on",
  ]);
});

it("exempts only the frame bridge refusal message", () => {
  const bridge =
    'send(refusal(id, "That isn\'t something a page can ask for"));';
  expect(wordsInText("apps/client/src/frames/bridge.ts", bridge)).toEqual([]);
  const wrongArgument = 'send(refusal("Request identifier", message));';
  expect(
    wordsInText("apps/client/src/frames/bridge.ts", wrongArgument),
  ).toEqual(["Request identifier"]);
  const display = '<p>{refusal("Permission denied")}</p>';
  expect(wordsInText("card.tsx", display)).toEqual(["Permission denied"]);
});

it("knows a words module by its name", () => {
  expect(isWordsModule("apps/client/src/people/words.ts")).toBe(true);
  expect(isWordsModule("catalog/apps/moods/src/ui/press-words.ts")).toBe(true);
  expect(isWordsModule("apps/client/src/apps/words.de.ts")).toBe(true);
  expect(isWordsModule("apps/client/src/auth/problems.ts")).toBe(false);
  expect(isWordsModule("apps/client/src/lights-card.tsx")).toBe(false);
});

it("takes single-word labels from the values of JSX expressions", () => {
  const text = [
    '<Button aria-label={"Save"} className={"flex"}>',
    '  {mode === "edit" ? (saved ? "Saved" : "Save") : `Done`}',
    '  {retry && "Retry"}',
    '  {label ?? "Close"}',
    '  {labels["open"]}',
    "</Button>",
  ].join("\n");
  expect(wordsInText("card.tsx", text)).toEqual([
    "Save",
    "Saved",
    "Save",
    "Done",
    "Retry",
    "Close",
  ]);
});
