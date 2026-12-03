import type { Language } from "@meetsanctum/app-sdk";

import { de } from "./places-settings-words.de";
import { en } from "./places-settings-words.en";

/** What Settings → Rooms and Floors says, by language. */
export const placesSettingsWords = { en, de };

/** Its words in a language, English where the language has none. */
export const placesWordsIn = (language: Language) =>
  placesSettingsWords[language] ?? placesSettingsWords.en;
