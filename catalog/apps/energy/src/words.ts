import type { Translations } from "@meetsanctum/app-sdk";
import type { Words } from "@meetsanctum/app-sdk/words";
import { en } from "./words.en.js";
import { de } from "./words.de.js";
export const energyWords = { en, de };
export function translated(
  word: (words: Words<typeof en>) => string,
): Translations {
  return { en: word(en), de: word(de) };
}
