import type { Language } from "@meetsanctum/app-sdk/languages";
import type { Words } from "@meetsanctum/app-sdk/words";
import { createContext, useContext, type ReactNode } from "react";

// The selected language for the shell and app pages. The shell provides
// it around itself and sends it to the frame runtime. Outside either,
// the selection defaults to English.

const LanguageContext = createContext<Language>("en");

/** Provides the selected language to the shell or an app page. */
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

/** The language selected for this screen. */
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

/**
 * A words module's entries and their language, falling back to English.
 * Use the returned language for the rendered text's `lang` attribute.
 */
export function useWords<T>(words: WordsByLanguage<T>): {
  language: Language;
  words: T | Words<T>;
} {
  const language = useLanguage();
  const translation = language === "en" ? undefined : words[language];
  return translation == null
    ? { language: "en", words: words.en }
    : { language, words: translation };
}
