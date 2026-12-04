import type { Translations } from "@meetsanctum/app-sdk";
import type { Words } from "@meetsanctum/app-sdk/words";

import { de } from "./words.de.js";
import { en } from "./words.en.js";

/** What Zigbee shows, by language. */
export const zigbeeWords = { en, de };

/** Zigbee's words in one language. */
export type ZigbeeWords = Words<typeof en>;

/** Words in every language Zigbee has, for its manifest and its waits. */
export function inEachLanguage(
  word: (words: ZigbeeWords) => string,
): Translations {
  return { en: word(en), de: word(de) };
}

/** What it waits for while Zigbee2MQTT isn't there, in each language. */
export const waitingForBridge = () =>
  inEachLanguage((words) => words.waitingForBridge);
