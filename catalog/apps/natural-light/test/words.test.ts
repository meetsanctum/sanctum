import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";

import { naturalLightWords } from "../src/words.js";

// Natural Light's words in German: every entry worded, and a room's count of
// lights that follow in each language.

const { en, de } = naturalLightWords;

it("words every entry in German", () => {
  expect(untranslatedEntries(en, de)).toEqual([]);
});

it("counts the lights that follow in a room in each language", () => {
  expect([en.someFollow(1, 2), en.someFollow(2, 3), en.allFollow(3)]).toEqual([
    "1 of 2 lights follows",
    "2 of 3 lights follow",
    "All 3 lights follow",
  ]);
  expect([de.someFollow(1, 2), de.someFollow(2, 3), de.allFollow(3)]).toEqual([
    "1 von 2 Lichtern folgt",
    "2 von 3 Lichtern folgen",
    "Alle 3 Lichter folgen",
  ]);
});
