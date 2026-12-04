import type { Language, Translations } from "@meetsanctum/app-sdk";
import type { Words } from "@meetsanctum/app-sdk/words";

import { de } from "./words.de.js";
import { en } from "./words.en.js";

/** What Ollama shows, by language. */
export const ollamaWords = { en, de };

/** Ollama's words in one language. */
export type OllamaWords = Words<typeof en>;

/** Ollama's words in the screen's language, with that language. */
export type Said = { language: Language; words: OllamaWords };

/** Words in every language Ollama has, for its manifest. */
export function inEachLanguage(
  word: (words: OllamaWords) => string,
): Translations {
  return { en: word(en), de: word(de) };
}
