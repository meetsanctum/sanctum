import type { Language } from "@meetsanctum/app-sdk";

import type { People } from "../people/people.js";
import type { Principal } from "./clients.js";

export function createScreenLanguages(options: {
  enabled?: boolean;
  home: () => Language;
  person: People["get"];
}) {
  // Each person's choice is read as live messages reach their clients and
  // kept until the person changes. The home's language can change separately.
  const preferences = new Map<string, Language | null>();
  const home = (): Language => (options.enabled ? options.home() : "en");

  function of(principal?: Principal | null): Language {
    const id = principal?.person?.id;
    if (!options.enabled || !id) return home();

    let language = preferences.get(id);
    if (language === undefined) {
      language = options.person(id)?.language ?? null;
      preferences.set(id, language);
    }
    return language ?? home();
  }

  return { home, of, forget: (id: string) => preferences.delete(id) };
}
