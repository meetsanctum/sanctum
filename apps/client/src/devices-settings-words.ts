import type { Language } from "@meetsanctum/app-sdk";

import { de } from "./devices-settings-words.de";
import { en } from "./devices-settings-words.en";

/** What Settings → Devices says, by language. */
export const devicesSettingsWords = { en, de };

/** Its words in a language, English where the language has none. */
export const devicesWordsIn = (language: Language) =>
  devicesSettingsWords[language] ?? devicesSettingsWords.en;
