import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { motionText, motionWhere } from "../src/motion";
import { clearAfterWords, sensitivityLabel } from "../src/motion-settings";
import { motionWords } from "../src/motion-words";

// Motion sensors' words: German words every entry, and a sensor's tile,
// the home's status and its settings say it in German.

// What German writes as English does: a sensor that is offline.
const sameInBoth = ["Offline"];

const clock = homeClock({ timeZone: "UTC" }).inLanguage("de");
const now = Date.parse("2026-10-31T12:00:00Z");

describe("motion sensors' words", () => {
  it("are all in German", () => {
    expect(
      untranslatedEntries(motionWords.en, motionWords.de, sameInBoth),
    ).toEqual([]);
  });

  it("say motion and quiet in the clock's language", () => {
    expect(motionText(clock, true, null, now)).toBe("Bewegung erkannt");
    expect(motionText(clock, false, "2026-10-30T22:00:00Z", now)).toBe(
      "Seit gestern ruhig",
    );
  });

  it("say where there is motion in German", () => {
    const motion = { answering: true, elsewhere: false };
    expect(motionWhere("de", { ...motion, rooms: ["Office", "Hall"] })).toBe(
      "Office und Hall",
    );
    expect(motionWhere("de", { ...motion, rooms: ["A", "B", "C"] })).toBe(
      "3 Räume",
    );
    expect(motionWhere("de", { ...motion, rooms: [] })).toBe("Ruhig");
  });

  it("name its settings in German", () => {
    expect(sensitivityLabel("de", "very_high")).toBe("Sehr hoch");
    expect(clearAfterWords("de", 60)).toBe("1 Minute");
    expect(clearAfterWords("de", 90)).toBe("90 Sekunden");
  });
});
