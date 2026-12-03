import type { Translations } from "@meetsanctum/app-sdk";
import type { Words } from "@meetsanctum/app-sdk/words";

import { de } from "./words.de.js";
import { en } from "./words.en.js";

/** What Natural Light says, by language. */
export const naturalLightWords = { en, de };

/**
 * Words in every language Natural Light has, for what the core picks a
 * language of: its manifest and its entities' names.
 */
export function inEachLanguage(
  word: (words: Words<typeof en>) => string,
): Translations {
  return { en: word(en), de: word(de) };
}
