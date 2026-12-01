import { languageIds, type Language } from "@meetsanctum/app-sdk";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { useSyncExternalStore, type ReactNode } from "react";

// The language supplied to the shell and app pages through LanguageProvider.
// The core says it once connected: the person's own on their devices, else
// the home's. Before then, use the last language it said for this client,
// then the device's first supported language, then English.
//
// Production builds always supply English. Development and display builds
// follow that selection and let `?language=` override it, and
// `?language=pseudo` writes copy read through useWords in the pseudo-language
// to show which copy uses it. The shell's HTML stays marked as English.

const remembered = "sanctum.language";

const isLanguage = (value: unknown): value is Language =>
  typeof value === "string" && (languageIds as string[]).includes(value);

let allowsSelection = false;
let asked: Language | undefined;
let pseudo = false;
let client: string | undefined;
let told: Language | undefined;
let selected: Language = "en";
let win: Window | undefined;
const listeners = new Set<() => void>();

function stored(): Language | undefined {
  if (client === undefined) return undefined;
  try {
    const value = win?.localStorage.getItem(remembered);
    if (!value) return undefined;
    const saved = JSON.parse(value);
    return saved?.client === client && isLanguage(saved.language)
      ? saved.language
      : undefined;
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
  const next: Language = allowsSelection
    ? (asked ?? told ?? devices() ?? "en")
    : "en";
  if (next === selected) return;
  selected = next;
  for (const listener of listeners) listener();
}

/**
 * Selects the screen language before the first render.
 */
export function followLanguage(
  target: Window = window,
  allowLanguages = false,
) {
  win = target;
  allowsSelection = allowLanguages;
  const query = allowLanguages
    ? new URLSearchParams(target.location.search).get("language")
    : null;
  pseudo = query === "pseudo";
  asked = pseudo ? "en" : isLanguage(query) ? query : undefined;
  apply();
  return () => {
    win = undefined;
    allowsSelection = false;
    asked = undefined;
    pseudo = false;
    client = undefined;
    told = undefined;
    selected = "en";
  };
}

/** Reads the remembered language only while its client is signed in. */
export function followClientLanguage(homeId: string, clientId: string) {
  client = JSON.stringify([homeId, clientId]);
  told = stored();
  apply();
  return () => {
    client = undefined;
    told = undefined;
    apply();
  };
}

/** The language the core picks this client's words in. */
export function chooseLanguage(language: Language | undefined) {
  if (
    !allowsSelection ||
    client === undefined ||
    !isLanguage(language) ||
    language === told
  )
    return;
  told = language;
  try {
    win?.localStorage.setItem(remembered, JSON.stringify({ client, language }));
  } catch {
    // A device that keeps nothing starts from its own languages instead.
  }
  apply();
}

/** Whether this device's screens follow languages other than English. */
export const followsLanguages = () => allowsSelection;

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
