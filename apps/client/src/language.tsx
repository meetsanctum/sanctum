import { languageIds, type Language } from "@meetsanctum/app-sdk";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { useSyncExternalStore, type ReactNode } from "react";

// The language supplied to the shell and app pages through LanguageProvider.
// The core says it once connected: the person's own on their devices, else
// the home's. Before then, use the last language it said, then the device's
// first supported language, then English.
//
// The shell's document is marked in the language it shows, for screen readers
// and the browser's hyphenation. Development and display builds let
// `?language=` override the selection, and `?language=pseudo` writes copy
// read through useWords in the pseudo-language to show which copy uses it.

const remembered = "sanctum.language";
const preferenceKey = "language";

const isLanguage = (value: unknown): value is Language =>
  typeof value === "string" && (languageIds as string[]).includes(value);

let asked: Language | undefined;
let pseudo = false;
let told: Language | undefined;
let kept: Language | undefined;
let selected: Language = "en";
let win: Window | undefined;
const listeners = new Set<() => void>();

function stored(target: Window): Language | undefined {
  try {
    const value = target.localStorage.getItem(remembered);
    return isLanguage(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

// The first of the device's languages Sanctum knows, by its language alone:
// "de-CH" is German.
function devices(): Language | undefined {
  const preferred = win?.navigator.languages ?? [];
  return preferred
    .map((tag) => tag.split("-")[0]?.toLowerCase())
    .find(isLanguage);
}

function apply() {
  const next: Language = asked ?? told ?? kept ?? devices() ?? "en";
  if (win) win.document.documentElement.lang = next;
  if (next === selected) return;
  selected = next;
  for (const listener of listeners) listener();
}

/**
 * Selects the screen language before the first render, letting the page's
 * query override it where `checksLooks`.
 */
export function followLanguage(target: Window = window, checksLooks = false) {
  win = target;
  const query = checksLooks
    ? new URLSearchParams(target.location.search).get("language")
    : null;
  pseudo = query === "pseudo";
  asked = pseudo ? "en" : isLanguage(query) ? query : undefined;
  kept = target.sanctumShell ? undefined : stored(target);
  apply();
  return () => {
    win = undefined;
    asked = undefined;
    pseudo = false;
    told = undefined;
    kept = undefined;
    selected = "en";
  };
}

/** Reads the desktop app's copy, which outlives the page's session. */
export async function followStoredLanguage() {
  const target = win;
  try {
    const value = await target?.sanctumShell?.preferences.get(preferenceKey);
    if (win === target && !told && isLanguage(value)) {
      kept = value;
      apply();
    }
  } catch {
    // A device that can't read its copy starts from its own languages.
  }
}

/** The language the core picks this device's words in, remembered for the next start. */
export function chooseLanguage(language: Language) {
  told = language;
  if (win?.sanctumShell) {
    void win.sanctumShell.preferences
      ?.set(preferenceKey, language)
      .catch(() => undefined);
  } else {
    try {
      win?.localStorage.setItem(remembered, language);
    } catch {
      // A device that keeps nothing starts from its own languages instead.
    }
  }
  apply();
}

/** Whether this device's screens write in the pseudo-language. */
export const showsPseudoLanguage = () => pseudo;

/** The selected language for this device's screens. */
export function useScreenLanguage(): Language {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => selected,
  );
}

/** Gives every screen below it the screen language. */
export function ScreenLanguage(props: { children: ReactNode }) {
  return (
    <LanguageProvider language={useScreenLanguage()} pseudo={pseudo}>
      {props.children}
    </LanguageProvider>
  );
}
