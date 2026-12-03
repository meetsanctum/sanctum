import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import {
  lowBatteryText,
  maintenanceHint,
  sinceWords,
} from "../src/maintenance";
import { maintenanceWords } from "../src/maintenance-words";

// Maintenance's words: German words every entry, and says when a device was
// last heard from and what its battery needs in German.

// Words German writes as English does: updates, counted or as a card's
// title, and a firmware's version.
const sameInBoth = ["7 Updates", "Updates", "Firmware 7"];

const clock = homeClock({ timeZone: "UTC" }).inLanguage("de");
const now = Date.parse("2026-10-31T12:00:00Z");

describe("Maintenance's words", () => {
  it("are all in German", () => {
    expect(
      untranslatedEntries(maintenanceWords.en, maintenanceWords.de, sameInBoth),
    ).toEqual([]);
  });

  it("say since when a device has been quiet in German", () => {
    expect(sinceWords("de", clock, "2026-10-30T09:00:00Z", now)).toBe(
      "gestern",
    );
    expect(sinceWords("de", clock, "2026-10-27T09:10:00Z", now)).toBe(
      "Dienstag",
    );
    expect(sinceWords("de", clock, "2026-10-12T09:00:00Z", now)).toBe(
      "dem 12. Oktober",
    );
  });

  it("say what a battery needs in German", () => {
    // German puts a no-break space before the percent sign.
    expect(lowBatteryText("de", 8)).toBe(
      "Batterie schwach, 8\u00a0%: bald ersetzen",
    );
    expect(lowBatteryText("de")).toBe("Batterie schwach: bald ersetzen");
    const low = {
      id: "hall",
      name: "Hall sensor",
      battery: 8,
      batteryLow: null,
      lastSeenAt: "2026-10-31T11:00:00Z",
      availability: "online",
      firmware: null,
      capabilities: [{ kind: "sensor" }],
    } as unknown as DeviceInfo;
    expect(maintenanceHint("de", [low], now)).toBe("1 Batterie");
  });
});
