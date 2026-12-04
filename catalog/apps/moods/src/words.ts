import type { Language, Translations } from "@meetsanctum/app-sdk";
import type { Words } from "@meetsanctum/app-sdk/words";

import { de } from "./words.de.js";
import { en } from "./words.en.js";

/** What Moods says, by language. */
export const moodsWords = { en, de };

/** Moods' words in one language. */
export type MoodsWords = Words<typeof en>;

/** Moods' words in the screen's language, with that language. */
export type Said = { language: Language; words: MoodsWords };

/**
 * Words in every language Moods has, for what the core picks a language
 * of: its manifest and its smart moods' names.
 */
export function inEachLanguage(
  word: (words: MoodsWords) => string,
): Translations {
  return { en: word(en), de: word(de) };
}

/**
 * A smart mood's or its group's name, by its id in the catalog (smart.ts);
 * undefined for one these words don't name.
 */
export function smartName(
  words: MoodsWords,
  kind: "moods" | "groups",
  id: string,
): string | undefined {
  const names: Readonly<Record<string, string>> = words.smart[kind];
  return Object.hasOwn(names, id) ? names[id] : undefined;
}

/** A smart mood's name in every language Moods has, by its definition's id. */
export function smartNames(id: string): Translations | undefined {
  const english = smartName(en, "moods", id);
  return english === undefined
    ? undefined
    : { en: english, de: smartName(de, "moods", id) ?? english };
}

/**
 * An automation's name made from a remote's or a room's name, shortened
 * where the whole would pass the core's limit on workflow names.
 */
export function workflowName(
  make: (name: string) => string,
  name: string,
  limit = 120,
) {
  const whole = make(name);
  if (whole.length <= limit) return whole;
  return make(
    name.slice(0, Math.max(0, name.length - (whole.length - limit))).trimEnd(),
  ).slice(0, limit);
}
