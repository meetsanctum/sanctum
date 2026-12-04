import { de } from "./press-words.de.js";
import { en } from "./press-words.en.js";
import type { Language } from "./languages.js";
import type { Words } from "./words.js";

export type PressWords = Words<typeof en> & {
  /** A language can word both the button and the press: "Ein-Taste drücken". */
  buttonPress?: (
    button: string,
    phrase: string,
    form: "label" | "phrase",
  ) => string;
};

/** What a remote's presses and buttons are called, by language. */
export const pressWords: Record<Language, PressWords> = { en, de };
