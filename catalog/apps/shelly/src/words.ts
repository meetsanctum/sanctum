import type { Translations } from "@meetsanctum/app-sdk";
import type { Words } from "@meetsanctum/app-sdk/words";

import { de } from "./words.de.js";
import { en } from "./words.en.js";

/** What Shelly shows, by language. */
export const shellyWords = { en, de };

/** Shelly's words in one language. */
export type ShellyWords = Words<typeof en>;

/** Words in every language Shelly has, for its manifest. */
export function inEachLanguage(
  word: (words: ShellyWords) => string,
): Translations {
  return { en: word(en), de: word(de) };
}
