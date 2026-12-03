import { z } from "zod";

import { languageIds, type Language } from "./languages.js";

// Words an app gives Sanctum: English, and other languages where the app
// has them. A plain string is English. The core picks one language before
// anything reaches a client, an app's page or an AI agent, so what travels
// is always a plain string. An app's definition and manifest hold every
// language it has, and so does what the core keeps of its words: devices'
// problems, found devices and what adding or repairing asks.

/** The same words in English and, where the app has them, other languages. */
export type Translations = { en: string } & Partial<
  Record<Exclude<Language, "en">, string>
>;

/** Words in English only, as a plain string, or in several languages. */
export type Localized = string | Translations;

/** A shape with each of its Localized words picked in one language. */
export type Picked<T> = T extends Translations
  ? string
  : T extends string | number | boolean | null | undefined
    ? T
    : T extends unknown[]
      ? Picked<T[number]>[]
      : T extends readonly unknown[]
        ? readonly Picked<T[number]>[]
        : T extends object
          ? { [Key in keyof T]: Picked<T[Key]> }
          : T;

/** The words in a language, or in English where they have none in it. */
export function picked(words: Localized, language: Language): string {
  return typeof words === "string" ? words : (words[language] ?? words.en);
}

/** Each language the words are in, English first. */
export function translationsOf(words: Localized): [Language, string][] {
  if (typeof words === "string") return [["en", words]];
  return languageIds.flatMap((language) => {
    const text = words[language];
    return text === undefined ? [] : [[language, text] as [Language, string]];
  });
}

/** The same words with each language's changed, such as trimmed. */
export function eachTranslation(
  words: Localized,
  change: (text: string) => string,
): Localized {
  if (typeof words === "string") return change(words);
  return Object.fromEntries(
    translationsOf(words).map(([language, text]) => [language, change(text)]),
  ) as Translations;
}

/** Whether a value is Localized words, each language's passing `check`. */
export function isLocalized(
  value: unknown,
  check: (text: string) => boolean = (text) => text.trim() !== "",
): value is Localized {
  if (typeof value === "string") return check(value);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const english = (value as { en?: unknown }).en;
  return (
    Object.hasOwn(value, "en") &&
    typeof english === "string" &&
    check(english) &&
    Object.entries(value).every(
      ([language, text]) =>
        language === "en" ||
        ((languageIds as string[]).includes(language) &&
          (text === undefined || (typeof text === "string" && check(text)))),
    )
  );
}

/** Whether the words have their own text in a language: a plain string only in English. */
export const hasLanguage = (words: Localized, language: Language) =>
  typeof words === "string" ? language === "en" : words[language] !== undefined;

/** Whether the words come in more than one language. */
export const isTranslated = (words: Localized) =>
  typeof words !== "string" && translationsOf(words).length > 1;

/**
 * A schema for Localized words: `text` checks English and, unless `others`
 * checks them, each other language the words are in.
 */
export function localizedSchema(
  text: z.ZodType<string, string>,
  others: z.ZodType<string, string> = text,
): z.ZodType<Localized, Localized> {
  return z.union([
    text,
    z.strictObject({
      en: text,
      ...Object.fromEntries(
        languageIds
          .filter((language) => language !== "en")
          .map((language) => [language, others.optional()]),
      ),
    }) as unknown as z.ZodType<Translations, Translations>,
  ]);
}
