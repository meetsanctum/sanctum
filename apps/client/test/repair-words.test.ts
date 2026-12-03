import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { repairWords } from "../src/repair-words";

// Repairing a device, and a driver's question's field, in German.

describe("repairing a device in German", () => {
  it("words every entry", () => {
    expect(untranslatedEntries(repairWords.en, repairWords.de)).toEqual([]);
  });

  it("names its app where it is known", () => {
    expect(repairWords.de.notRunning("Zigbee")).toBe(
      "Zigbee läuft nicht und kann es deshalb gerade nicht reparieren.",
    );
    expect(repairWords.de.notRunning(null)).toBe(
      "Seine App läuft nicht und kann es deshalb gerade nicht reparieren.",
    );
  });
});
