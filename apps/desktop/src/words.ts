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
 * ("de-CH" is German), else English. A packaged app stays English while
 * screens do, as the client's production builds keep them.
 */
export function desktopLanguage(options: {
  isPackaged: boolean;
  preferred: readonly string[];
}): DesktopLanguage {
  if (options.isPackaged) return "en";
  for (const tag of options.preferred) {
    const language = tag.split(/[-_]/)[0]?.toLowerCase();
    if (language && Object.hasOwn(desktopWords, language)) {
      return language as DesktopLanguage;
    }
  }
  return "en";
}
