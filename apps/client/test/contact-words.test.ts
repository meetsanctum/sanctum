import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { contactsStatus, contactText, contactTypes } from "../src/contact";
import { contactWeekHeadline } from "../src/contact-history-data";
import { contactWords } from "../src/contact-words";

// Contact sensors' words: German words every entry, and a sensor's tile,
// the home's status and a week say it in German.

// What German writes as English does: a sensor that is offline.
const sameInBoth = ["Offline"];

const clock = homeClock({ timeZone: "UTC" }).inLanguage("de");
const now = Date.parse("2026-10-31T12:00:00Z");

describe("contact sensors' words", () => {
  it("are all in German", () => {
    expect(
      untranslatedEntries(contactWords.en, contactWords.de, sameInBoth),
    ).toEqual([]);
  });

  it("say since when a sensor is open in the clock's language", () => {
    expect(contactText(clock, false, null, now)).toBe("Geschlossen");
    expect(
      contactText(clock, true, new Date(now - 12 * 60_000).toISOString(), now),
    ).toBe("Seit 12 Min. offen");
    expect(contactText(clock, true, "2026-10-31T09:30:00Z", now)).toBe(
      "Seit 09:30 offen",
    );
    expect(contactText(clock, true, "2026-10-30T09:30:00Z", now)).toBe(
      "Seit gestern offen",
    );
  });

  it("count and name them in German", () => {
    expect(contactsStatus("de", { open: 2, closed: 1, unknown: 0 })).toBe(
      "2 offen",
    );
    expect(contactsStatus("de", { open: 0, closed: 3, unknown: 0 })).toBe(
      "Alle geschlossen",
    );
    expect(contactTypes("de").map(({ title }) => title)).toEqual([
      "Türen",
      "Fenster",
      "Kontaktsensoren",
    ]);
  });

  it("say a week with nothing open as a whole sentence", () => {
    const days = Array.from({ length: 7 }, (_, back) => ({
      start: clock.startOfDay(now, 6 - back),
      on: 0,
      known: 24 * 3600,
    }));
    expect(contactWeekHeadline(clock, days, now)).toBe(
      "Die ganze Woche nicht geöffnet",
    );
  });
});
