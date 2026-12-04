import type { Translations } from "@meetsanctum/app-sdk";
import { translationsFrom, type Words } from "@meetsanctum/app-sdk/words";

import { de } from "./words.de.js";
import { en } from "./words.en.js";

/** What ESPHome shows, by language. */
export const esphomeWords = { en, de };

/** ESPHome's words in one language. */
export type EsphomeWords = Words<typeof en>;

/** Words in every language ESPHome has, for its manifest. */
export function inEachLanguage(
  word: (words: EsphomeWords) => string,
): Translations {
  return translationsFrom(esphomeWords, word);
}
