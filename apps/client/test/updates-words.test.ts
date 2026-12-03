import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { updatesWords } from "../src/updates-words";

// System's Updates card: German words every entry.

// Words German writes as English does: the card's name, a fact's, the
// builds, and a day and a time.
const sameInBoth = ["Updates", "Version", "Builds", "7 Builds", "7, 8"];

describe("the Updates card's words", () => {
  it("are all in German", () => {
    expect(
      untranslatedEntries(updatesWords.en, updatesWords.de, sameInBoth),
    ).toEqual([]);
  });
});
