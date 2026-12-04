import type { Translations } from "@meetsanctum/app-sdk";
import { translationsFrom, type Words } from "@meetsanctum/app-sdk/words";

import { de } from "./words.de.js";
import { en } from "./words.en.js";

/** What Zigbee shows, by language. */
export const zigbeeWords = { en, de };

/** Zigbee's words in one language. */
export type ZigbeeWords = Words<typeof en>;

/** Words in every language Zigbee has, for its manifest. */
export function inEachLanguage(
  word: (words: ZigbeeWords) => string,
): Translations {
  return translationsFrom(zigbeeWords, word);
}
