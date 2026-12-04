import type { Translations } from "@meetsanctum/app-sdk";
import type { Words } from "@meetsanctum/app-sdk/words";

import { de } from "./words.de.js";
import { en } from "./words.en.js";

/** What Apple Home Devices shows, by language. */
export const appleHomeDevicesWords = { en, de };

/** Apple Home Devices' words in one language. */
export type AppleHomeDevicesWords = Words<typeof en>;

/** Words in every language Apple Home Devices has, for its manifest. */
export function inEachLanguage(
  word: (words: AppleHomeDevicesWords) => string,
): Translations {
  return { en: word(en), de: word(de) };
}
