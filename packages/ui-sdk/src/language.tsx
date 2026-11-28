import type { Language } from "@meetsanctum/app-sdk/languages";
import type { Words } from "@meetsanctum/app-sdk/words";
import { createContext, useContext, type ReactNode } from "react";

// Which language a screen is written in, for the shell and for each app's
// page in its frame: the shell provides it around itself, and the frame
// runtime from what the shell tells the page. Outside either, as in a
// test, English.

const LanguageContext = createContext<Language>("en");

/** Where the shell and a page's frame say which language screens use. */
export function LanguageProvider(props: {
  language: Language;
  children: ReactNode;
}) {
  return (
    <LanguageContext.Provider value={props.language}>
      {props.children}
    </LanguageContext.Provider>
  );
}

/** The language this screen is written in. */
export function useLanguage(): Language {
  return useContext(LanguageContext);
}

/**
 * A words module's entries in the screen's language: English's and, where
 * a language has its own, that language's.
 */
export type WordsByLanguage<T> = { en: T } & Partial<
  Record<Exclude<Language, "en">, Words<T>>
>;

/** A words module's entries in this screen's language, else English's. */
export function useWords<T>(words: WordsByLanguage<T>): T | Words<T> {
  const language = useLanguage();
  return (language === "en" ? undefined : words[language]) ?? words.en;
}
