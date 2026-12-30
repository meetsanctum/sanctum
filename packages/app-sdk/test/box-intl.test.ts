import { afterEach, describe, expect, it, vi } from "vitest";

import type { BoxCalls } from "../src/box-calls.js";
import { answers, dateFormats, orderedNames } from "./intl-cases.js";

// The zones' rules as Node knows them, which the box program brings to a box.
const nodeIntl = Intl;
const formats = new Map<string, Intl.DateTimeFormat>();
const offsets = new Map<string, number>();
function zoneOffset(timeZone: string, at: number) {
  // Each moment is asked for once per format, and Node is slow to tell.
  const known = offsets.get(`${timeZone} ${at}`);
  if (known !== undefined) return known;
  let format = formats.get(timeZone);
  if (!format) {
    try {
      format = new nodeIntl.DateTimeFormat("en-US", {
        timeZone,
        timeZoneName: "longOffset",
      });
    } catch {
      return null;
    }
    formats.set(timeZone, format);
  }
  const name = format.formatToParts(at).at(-1)!.value;
  const [, sign, ...units] = /^GMT(?:([+-])(\d\d):(\d\d)(?::(\d\d))?)?$/.exec(
    name,
  )!;
  const [hours = 0, minutes = 0, seconds = 0] = units.map((n) =>
    Number(n ?? 0),
  );
  const size = hours * 3600 + minutes * 60 + seconds;
  const offset = sign === "-" ? -size : size;
  offsets.set(`${timeZone} ${at}`, offset);
  return offset;
}
(globalThis as { sanctumBox?: Partial<BoxCalls> }).sanctumBox = { zoneOffset };
const { BoxIntl } = await import("../src/box-intl.js");

/**
 * What the SDK's clock and words write with an `Intl`: every text the home
 * clock has, so that a new one is asked for as well.
 */
async function written(intl: unknown) {
  // Both keep the formats they made, so each `Intl` gets its own.
  vi.resetModules();
  vi.stubGlobal("Intl", intl);
  const { homeClock, hourCycles } = await import("../src/clock.js");
  const words = await import("../src/words.js");
  const answers: Record<string, unknown> = {};
  const moments = [
    ...[0, 5, 11, 12, 18, 23].map((hour) => Date.UTC(2026, hour, 9, hour, 7)),
    // Each day of a week, and the nights the clocks change in Zurich.
    ...[1, 2, 3, 4, 5, 6, 7].map((day) => Date.UTC(2026, 8, day, 13, 5, 9)),
    Date.UTC(2026, 2, 29, 1),
    Date.UTC(2026, 9, 25, 1),
    NaN,
  ];
  for (const language of ["en", "de"] as const) {
    for (const hourCycle of hourCycles) {
      for (const timeZone of ["Europe/Zurich", "America/New_York", "UTC"]) {
        const clock = homeClock({ timeZone, hourCycle, language });
        const asked = `${language} ${hourCycle} ${timeZone}`;
        answers[asked] = clock.timeZone;
        for (const [name, method] of Object.entries(clock)) {
          if (!name.endsWith("Text")) continue;
          const text = method as (of: number | string) => string;
          const of =
            name === "wallTimeText" ? ["00:00", "7:30", "19:05"] : moments;
          answers[`${asked} ${name}`] = of.map((each) => text(each));
        }
        answers[`${asked} parts`] = moments
          .filter((at) => !Number.isNaN(at))
          .map((at) => [clock.parts(at), clock.date(at), clock.startOfDay(at)]);
      }
    }
    for (const maximumFractionDigits of [undefined, 0, 1, 2, 3]) {
      answers[`${language} number ${maximumFractionDigits}`] = [
        0, 1, -1.25, 21.45, 1250.5, 1234567.891,
      ].map((value) =>
        words.number(
          language,
          value,
          maximumFractionDigits === undefined
            ? undefined
            : { maximumFractionDigits },
        ),
      );
    }
    answers[`${language} plural`] = [0, 1, 1.5, 2, 1000].map((count) =>
      words.plural(language, count, { one: "# light", other: "# lights" }),
    );
    for (const options of dateOptions) {
      answers[`${language} date ${JSON.stringify(options)}`] = moments.map(
        (at) => words.date(language, at, options),
      );
    }
  }
  return answers;
}

// The formats of a day that both languages have.
const dateOptions = dateFormats
  .filter(([locale]) => locale === "de-DE")
  .map(([, options]) => ({ timeZone: "Europe/Zurich", ...options }));

describe("a box's Intl", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("writes every text of the home clock and the words as Node's", async () => {
    const node = await written(Intl);
    vi.unstubAllGlobals();
    const texts = Object.keys(node).filter((asked) => asked.endsWith("Text"));
    // Two languages, two hour cycles and three zones, nine texts at least.
    expect(texts.length).toBeGreaterThanOrEqual(12 * 9);
    expect(await written(BoxIntl)).toEqual(node);
  });

  it("answers as Node's for everything the SDK and apps ask", () => {
    const nodes = answers(Intl);
    let asked = 0;
    for (const answer of answers(BoxIntl as unknown as typeof Intl)) {
      asked++;
      const node = nodes.next().value as string;
      if (answer !== node) expect(answer).toBe(node);
    }
    expect(nodes.next().done).toBe(true);
    expect(asked).toBeGreaterThan(1_500);
    // A fifth of a second alone, and CI's computer has taken fifty times as
    // long for it while it ran every package's tests at once.
  }, 30_000);

  it("sorts letters and digits put together at random as Node does", () => {
    // Always the same ones, so that a failure happens again.
    let seed = 7;
    const below = (limit: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % limit;
    };
    const letters = orderedNames.filter((name) => [...name].length === 1);
    const name = () =>
      Array.from(
        { length: 1 + below(5) },
        () => letters[below(letters.length)],
      ).join("");
    for (const numeric of [true, false]) {
      const ours = new BoxIntl.Collator("de-DE", { numeric });
      const nodes = new Intl.Collator("de-DE", { numeric });
      for (let count = 0; count < 5_000; count++) {
        const [a, b] = [name(), name()];
        if (Math.sign(ours.compare(a, b)) !== Math.sign(nodes.compare(a, b))) {
          expect.fail(`${JSON.stringify([a, b])}: ${ours.compare(a, b)}`);
        }
      }
    }
  });

  it("tells the box's own zone", () => {
    const { DateTimeFormat } = BoxIntl;
    expect(DateTimeFormat().resolvedOptions().timeZone).toBe("UTC");
  });

  it("says what it doesn't have rather than answer wrong", () => {
    const make =
      (kind: keyof typeof BoxIntl, locale: string, options?: object) => () =>
        new (BoxIntl[kind] as any)(locale, options);
    expect(make("NumberFormat", "fr-FR")).toThrow(
      "A box has no number format for the locale fr-FR",
    );
    expect(make("NumberFormat", "de", { style: "percent" })).toThrow(
      "A box has no number format with style: percent",
    );
    expect(make("Collator", "en", { sensitivity: "base" })).toThrow(
      "A box has no collator with sensitivity: base",
    );
    expect(make("ListFormat", "it")).toThrow(
      "no list format for the locale it",
    );
    expect(make("PluralRules", "pl")).toThrow(
      "no plural rules for the locale pl",
    );
    expect(make("DateTimeFormat", "de-DE", { dateStyle: "full" })).toThrow(
      "A box has no date format for the locale de-DE with dateStyle:full",
    );
    expect(make("DateTimeFormat", "fr-FR", { weekday: "short" })).toThrow(
      "A box has no date format for the locale fr-FR with weekday:short",
    );
    expect(make("DateTimeFormat", "en-US", { timeZone: "Mars/Base" })).toThrow(
      "Invalid time zone specified: Mars/Base",
    );
  });
});
