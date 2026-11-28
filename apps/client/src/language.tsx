import { languageIds, type Language } from "@meetsanctum/app-sdk";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { useSyncExternalStore, type ReactNode } from "react";

// Which language this device's screens are written in, said on <html> and
// to every screen and app's page through ui-sdk's LanguageProvider. It is
// the home's language once the core has said it. Before then, as on the
// screens before signing in, it is the language this device last saw for
// its home, else the first of the device's own languages Sanctum knows,
// else English.
//
// Production builds write every screen in English. Development and display
// builds write in the language above, or the one `?language=` names in the
// page's address, to see the screens in another language.

const remembered = "sanctum.language";

const isLanguage = (value: unknown): value is Language =>
  typeof value === "string" && (languageIds as string[]).includes(value);

let writesLanguages = false;
let asked: Language | undefined;
let home: Language | undefined;
let shown: Language = "en";
let win: Window | undefined;
const listeners = new Set<() => void>();

function stored(): Language | undefined {
  try {
    const value = win?.localStorage.getItem(remembered);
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
  const next: Language = writesLanguages
    ? (asked ?? home ?? stored() ?? devices() ?? "en")
    : "en";
  if (win) win.document.documentElement.lang = next;
  if (next === shown) return;
  shown = next;
  for (const listener of listeners) listener();
}

/**
 * Says on <html> which language the screens are in. Called before the first
 * render, so no screen is drawn in another before it.
 */
export function followLanguage(
  target: Window = window,
  allowLanguages = false,
) {
  win = target;
  writesLanguages = allowLanguages;
  const query = allowLanguages
    ? new URLSearchParams(target.location.search).get("language")
    : null;
  asked = isLanguage(query) ? query : undefined;
  apply();
  return () => {
    win = undefined;
    writesLanguages = false;
    asked = undefined;
    home = undefined;
    shown = "en";
  };
}

/** The home's language, as the core says it, remembered for the next start. */
export function chooseHomeLanguage(language: Language) {
  home = language;
  try {
    win?.localStorage.setItem(remembered, language);
  } catch {
    // A device that keeps nothing starts from its own languages instead.
  }
  apply();
}

/** The language this device's screens are in now. */
export function useScreenLanguage(): Language {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shown,
  );
}

/** Gives every screen below it the screen language. */
export function ScreenLanguage(props: { children: ReactNode }) {
  return (
    <LanguageProvider language={useScreenLanguage()}>
      {props.children}
    </LanguageProvider>
  );
}
