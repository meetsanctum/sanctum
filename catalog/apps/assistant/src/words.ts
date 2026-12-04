import type { Translations } from "@meetsanctum/app-sdk";
import type { Words } from "@meetsanctum/app-sdk/words";

import { de } from "./words.de.js";
import { en } from "./words.en.js";

/** What the Assistant shows, by language. */
export const assistantWords = { en, de };

/** The Assistant's words in one language. */
export type AssistantWords = Words<typeof en>;

/** Words in every language the Assistant has, for its manifest. */
export function inEachLanguage(
  word: (words: AssistantWords) => string,
): Translations {
  return { en: word(en), de: word(de) };
}
