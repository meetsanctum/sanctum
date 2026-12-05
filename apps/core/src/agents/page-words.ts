import type { Language } from "@meetsanctum/app-sdk";

import { de } from "./page-words.de.js";
import { en } from "./page-words.en.js";

const pageWords = { en, de };

/** The pages where people decide what AI agents may do, in a language. */
export const pagesIn = (language: Language) => pageWords[language];
