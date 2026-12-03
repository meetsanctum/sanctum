import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { homeWords } from "../src/home-words";
import { sidebarWords } from "../src/sidebar-words";

// Home's and the sidebar's words in German: every entry worded.

describe("Home's words", () => {
  it("word every entry in German", () => {
    expect(untranslatedEntries(homeWords.en, homeWords.de)).toEqual([]);
  });
});

describe("the sidebar's words", () => {
  it("word every entry in German", () => {
    // Names German takes as they are.
    expect(
      untranslatedEntries(sidebarWords.en, sidebarWords.de, [
        "Dashboards",
        "Apps",
      ]),
    ).toEqual([]);
  });
});
