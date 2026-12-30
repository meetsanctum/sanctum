import { describe, expect, it } from "vitest";

import type { BoxCalls } from "../src/box-calls.js";
import { answers, orderedNames } from "./intl-cases.js";

// The zones' rules as Node knows them, which the box program brings to a box.
const formats = new Map<string, Intl.DateTimeFormat>();
function zoneOffset(timeZone: string, at: number) {
  let format = formats.get(timeZone);
  if (!format) {
    try {
      format = new Intl.DateTimeFormat("en-US", {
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
  const offset = hours * 3600 + minutes * 60 + seconds;
  return sign === "-" ? -offset : offset;
}
(globalThis as { sanctumBox?: Partial<BoxCalls> }).sanctumBox = { zoneOffset };
const { BoxIntl } = await import("../src/box-intl.js");

describe("a box's Intl", () => {
  it("answers as Node's for everything the SDK and apps ask", () => {
    const nodes = answers(Intl);
    let asked = 0;
    for (const answer of answers(BoxIntl as unknown as typeof Intl)) {
      asked++;
      const node = nodes.next().value as string;
      if (answer !== node) expect(answer).toBe(node);
    }
    expect(nodes.next().done).toBe(true);
    expect(asked).toBeGreaterThan(5_000);
    // Thousands of answers, each asked twice: seconds on a busy computer.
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
      for (let count = 0; count < 20_000; count++) {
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
