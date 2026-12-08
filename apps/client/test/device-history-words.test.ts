import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import {
  dayHeadline,
  durationText,
  spanText,
  weekHeadline,
  type Day,
  type Span,
} from "../src/device-history-data";
import { historyWords } from "../src/device-history-words";

// A device's History in German: every entry worded, its times in German's
// units and its days from the clock in German.

const clock = homeClock().inLanguage("de");
const hour = 3_600_000;
const now = new Date(2026, 9, 30, 18, 0).getTime();
const from = now - 24 * hour;

const span = (changes: Partial<Span>): Span => ({
  from,
  to: now,
  known: true,
  offline: false,
  on: false,
  brightness: null,
  colour: "#ffffff",
  ...changes,
});

describe("a device's History in German", () => {
  it("words every entry", () => {
    expect(
      untranslatedEntries(historyWords.en, historyWords.de, [
        "Offline",
        "7 kWh",
      ]),
    ).toEqual([]);
  });

  it("says how long in German's units", () => {
    expect(durationText("de", 90 * 60)).toBe("1 Std. 30 Min.");
    expect(durationText("de", 20)).toBe("unter einer Minute");
    expect(spanText("de", span({ on: true, brightness: 40 }))).toBe(
      "40\u00a0%",
    );
    expect(spanText("de", span({ on: false }))).toBe("Aus");
  });

  it("says what the day and the week come to, with days in German", () => {
    expect(dayHeadline(clock, [span({ on: true })], from, now)).toBe(
      "24 Std. eingeschaltet",
    );
    expect(dayHeadline(clock, [], from, now)).toBe("Noch unbekannt");
    const day = (back: number, on: number): Day => ({
      start: clock.startOfDay(now, back),
      on,
      known: on > 0 ? on : 3600,
    });
    expect(weekHeadline(clock, [day(1, 2 * 3600), day(0, 0)], now)).toBe(
      "2 Std. pro Tag",
    );
    const wednesday = new Date(2026, 9, 28, 12).getTime();
    expect(
      weekHeadline(
        clock,
        [
          { start: clock.startOfDay(wednesday), on: 0, known: 3600 },
          day(0, 0),
          ...Array.from({ length: 5 }, () => ({
            start: 0,
            on: 0,
            known: 0,
          })),
        ],
        now,
      ),
    ).toBe("Aus seit Mi");
  });
});
