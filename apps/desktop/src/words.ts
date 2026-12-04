import type { Words } from "@meetsanctum/app-sdk/words";

import { de } from "./words.de.js";
import { en } from "./words.en.js";

/** What the desktop app shows, by language. */
export const desktopWords = { en, de };

export type DesktopLanguage = keyof typeof desktopWords;
export type DesktopWords = Words<typeof en>;

/**
 * The language of the desktop app's own words, as a Mac picks an app's: the
 * first of the system's preferred languages it has, by the language alone
 * ("de-CH" is German), else English.
 */
export function desktopLanguage(preferred: readonly string[]): DesktopLanguage {
  for (const tag of preferred) {
    const language = tag.split(/[-_]/)[0]?.toLowerCase();
    if (language && Object.hasOwn(desktopWords, language)) {
      return language as DesktopLanguage;
    }
  }
  return "en";
}
