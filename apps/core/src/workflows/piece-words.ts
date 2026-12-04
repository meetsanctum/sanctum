import type { Translations } from "@meetsanctum/app-sdk";
import type { Words } from "@meetsanctum/app-sdk/words";

import { de } from "./piece-words.de.js";
import { en } from "./piece-words.en.js";

/** What the core's own workflow pieces say, by language. */
export const pieceWords = { en, de };

/**
 * Words in every language the core's pieces have, for the editor's list to
 * pick the client's language of, as it does an app's pieces.
 */
export function inEachLanguage(
  word: (words: Words<typeof en>) => string,
): Translations {
  return { en: word(en), de: word(de) };
}
