import type { Translations } from "@meetsanctum/app-sdk";
import { de } from "./words.de.js";
import { en } from "./words.en.js";

export function words(key: keyof typeof en): Translations {
  return { en: en[key], de: de[key] };
}
