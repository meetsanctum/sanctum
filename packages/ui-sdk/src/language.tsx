import type { Language } from "@meetsanctum/app-sdk/languages";
import type { Words } from "@meetsanctum/app-sdk/words";
import {
  createContext,
  isValidElement,
  useContext,
  type ReactNode,
} from "react";

// The selected language for the shell and app pages. The shell provides
// it around itself and sends it to the frame runtime. Outside either,
// the selection defaults to English.
//
// The pseudo-language, which development and display builds choose with
// `?language=pseudo`, writes English copy read through useWords accented,
// stretched by about a third and in brackets, "[Lîğĥţš···]": words that
// aren't read through the hook stay plain, and words that would overflow
// in a longer language do.

type Selection = { language: Language; pseudo: boolean };

const LanguageContext = createContext<Selection>({
  language: "en",
  pseudo: false,
});

/** Provides the selected language to the shell or an app page. */
export function LanguageProvider(props: {
  language: Language;
  /** Writes English copy read through useWords in the pseudo-language. */
  pseudo?: boolean;
  children: ReactNode;
}) {
  const { language, pseudo = false } = props;
  return (
    <LanguageContext.Provider value={selectionOf(language, pseudo)}>
      {props.children}
    </LanguageContext.Provider>
  );
}

// One selection object for each, so consumers don't draw again for nothing.
const selections = new Map<string, Selection>();
function selectionOf(language: Language, pseudo: boolean): Selection {
  const key = `${language}|${pseudo}`;
  let selection = selections.get(key);
  if (!selection) {
    selection = { language, pseudo };
    selections.set(key, selection);
  }
  return selection;
}

/** The language selected for this screen. */
export function useLanguage(): Language {
  return useContext(LanguageContext).language;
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
  const { language, pseudo } = useContext(LanguageContext);
  if (pseudo) return { language: "en", words: pseudoWords(words.en) };
  const translation = language === "en" ? undefined : words[language];
  return translation == null
    ? { language: "en", words: words.en }
    : { language, words: translation };
}

const accented: Record<string, string> = {
  a: "á",
  e: "é",
  i: "î",
  o: "ô",
  u: "û",
  y: "ý",
  c: "ç",
  n: "ñ",
  s: "š",
  g: "ğ",
  h: "ĥ",
  t: "ţ",
  z: "ž",
  l: "ł",
  d: "ď",
  A: "Á",
  E: "É",
  I: "Î",
  O: "Ô",
  U: "Û",
  Y: "Ý",
  C: "Ç",
  N: "Ñ",
  S: "Š",
  G: "Ğ",
  H: "Ĥ",
  T: "Ţ",
  Z: "Ž",
  L: "Ł",
  D: "Ď",
};

/** A text in the pseudo-language: accented, a third longer, in brackets. */
function pseudoText(text: string): string {
  if (text === "") return text;
  const letters = [...text.matchAll(/\p{L}/gu)].length;
  const accents = text.replace(
    /[A-Za-z]/g,
    (letter) => accented[letter] ?? letter,
  );
  return `[${accents}${"·".repeat(Math.ceil(letters / 3))}]`;
}

const pseudoOf = new WeakMap<object, unknown>();
const originalOf = new WeakMap<object, object>();

// A words module's entries in the pseudo-language, each module once.
function pseudoWords<T>(words: T): Words<T> {
  if (typeof words === "string") return pseudoText(words) as Words<T>;
  if (typeof words === "function") {
    const format = words as (...args: unknown[]) => unknown;
    return function (this: object, ...args: unknown[]) {
      // Methods read the original entries before their result is rewritten.
      return pseudoWords(format.apply(originalOf.get(this) ?? this, args));
    } as Words<T>;
  }
  if (typeof words !== "object" || words === null) return words as Words<T>;
  if (isValidElement(words)) return words as Words<T>;
  const made = pseudoOf.get(words);
  if (made) return made as Words<T>;

  const array = Array.isArray(words);
  const prototype: unknown = Object.getPrototypeOf(words);
  if (!array && prototype !== Object.prototype && prototype !== null) {
    return words as Words<T>;
  }
  const pseudo = array
    ? words.map((entry) => pseudoWords(entry))
    : Object.fromEntries(
        Object.entries(words).map(([key, entry]) => [key, pseudoWords(entry)]),
      );
  pseudoOf.set(words, pseudo);
  originalOf.set(pseudo, words);
  return pseudo as Words<T>;
}
