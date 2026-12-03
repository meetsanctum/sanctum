import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { sensorWords } from "../src/sensor-words";

// A sensor's detail's words: German words every entry.

describe("a sensor's detail's words", () => {
  it("are all in German", () => {
    expect(untranslatedEntries(sensorWords.en, sensorWords.de)).toEqual([]);
  });
});
