import { dateFormatter, formatDate } from "./date-format.js";
import { languageIds, languages, type Language } from "./languages.js";
import type { Translations } from "./localized.js";

// How Sanctum writes numbers, counts, lists and dates, and sorts names, in
// a language: each in the locale its catalog entry names, with the `Intl`
// object reused per language and options, since making one is what costs
// on a slow device.

const made = new Map<string, unknown>();

function once<T>(key: string, make: () => T): T {
  let found = made.get(key) as T | undefined;
  if (found === undefined) {
    found = make();
    made.set(key, found);
  }
  return found;
}

const localeOf = (language: Language) => languages[language].locale;

/** A number as the language writes it: "1,250.5" in English. */
export function number(
  language: Language,
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  return once(
    `number|${language}|${JSON.stringify(options ?? {})}`,
    () => new Intl.NumberFormat(localeOf(language), options),
  ).format(value);
}

/**
 * A count with the noun its number takes, "# " standing for the count:
 * plural("en", 3, { one: "# light", other: "# lights" }) is "3 lights".
 */
export type PluralForms = { one: string; other: string } & Partial<
  Record<Exclude<Intl.LDMLPluralRule, "one" | "other">, string>
>;

export function plural(
  language: Language,
  count: number,
  forms: PluralForms,
): string {
  const rules = once(
    `plural|${language}`,
    () => new Intl.PluralRules(localeOf(language)),
  );
  const form = forms[rules.select(count)] ?? forms.other;
  return form.replaceAll("#", number(language, count));
}

/**
 * Items as one list, "a, b and c" in English, or "a, b or c" for a choice
 * between them. One item is itself, none is "".
 */
export function list(
  language: Language,
  items: readonly string[],
  type: "conjunction" | "disjunction" = "conjunction",
): string {
  return once(
    `list|${language}|${type}`,
    () => new Intl.ListFormat(localeOf(language), { type }),
  ).format(items);
}

/**
 * A date or time as the language writes it, or "Invalid Date" for an
 * instant that isn't one.
 */
export function date(
  language: Language,
  value: Date | number,
  options: Intl.DateTimeFormatOptions,
): string {
  return formatDate(value, () =>
    dateFormatter(
      `words|${language}|${JSON.stringify(options)}`,
      localeOf(language),
      options,
    ),
  );
}

/**
 * How the language orders names, numbers within them by their value:
 * "Light 2" before "Light 10". For sorting what people read, not ids.
 */
export function compare(language: Language): (a: string, b: string) => number {
  return once(
    `compare|${language}`,
    () => new Intl.Collator(localeOf(language), { numeric: true }).compare,
  );
}

/**
 * A words module's entries in another language: the same names, nesting and
 * function parameters as English's, each string any string, so a language
 * has to word every entry but may word it freely.
 */
export type Words<T> = T extends string
  ? string
  : T extends (...args: infer A) => infer R
    ? (...args: A) => Words<R>
    : T extends object
      ? { readonly [K in keyof T]: Words<T[K]> }
      : T;

/** Selects the same text from each language an app has for its manifest. */
export function translationsFrom<T>(
  words: { en: T } & Partial<
    Record<Exclude<Language, "en">, Words<NoInfer<T>>>
  >,
  select: (words: T | Words<T>) => string,
): Translations {
  const translations: Translations = { en: select(words.en) };
  for (const language of languageIds) {
    if (language === "en") continue;
    const translation = words[language];
    if (translation !== undefined) translations[language] = select(translation);
  }
  return translations;
}

/**
 * A language's entries left blank or the same as English, ignoring case,
 * which types can't see: each string, and what each function writes for
 * sample values, by its path ("charts.today", "overDay()"). Words that are
 * the same in both languages ("Sensor", "Orange") are listed in
 * `sameInBoth`. Each words module's tests check their languages with it.
 */
export function untranslatedEntries(
  en: unknown,
  other: unknown,
  sameInBoth: Iterable<string> = [],
): string[] {
  const same = new Set(sameInBoth);
  function problems(en: unknown, other: unknown, path: string): string[] {
    if (typeof other === "string") {
      if (!other.trim()) return [`${path}: blank`];
      return typeof en === "string" &&
        en.toLowerCase() === other.toLowerCase() &&
        !same.has(other)
        ? [`${path}: “${other}”`]
        : [];
    }
    if (typeof other === "function") {
      const source = typeof en === "function" ? en : undefined;
      const samples = Array.from(
        { length: (source ?? other).length },
        (_, at) => 7 + at,
      );
      return problems(source?.(...samples), other(...samples), `${path}()`);
    }
    if (typeof other === "object" && other !== null) {
      return Object.entries(other).flatMap(([key, entry]) =>
        problems(
          (en as Record<string, unknown> | null)?.[key],
          entry,
          path ? `${path}.${key}` : key,
        ),
      );
    }
    return [];
  }
  return problems(en, other, "");
}
