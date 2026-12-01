import { speechLanguage, type Language } from "@meetsanctum/app-sdk";

import type { People } from "../people/people.js";
import type { Principal } from "./clients.js";

// Which language a client reads what the core picks in: its person's own on
// their devices, else the home's, while screens follow the home's language
// (CORE_SCREEN_LANGUAGE); English otherwise. A typed request is in the
// speech language of the person who typed it, or of the home on a shared
// device.
export function createScreenLanguages(options: {
  enabled?: boolean;
  // The home's language, as Household sets it.
  home: () => Language;
  person: People["get"];
}) {
  // Each person's choice is read as live messages reach their clients and
  // kept until the person changes.
  const preferences = new Map<string, Language | null>();

  function own(principal?: Principal | null): Language | null {
    const id = principal?.person?.id;
    if (!id) return null;
    let language = preferences.get(id);
    if (language === undefined) {
      language = options.person(id)?.language ?? null;
      preferences.set(id, language);
    }
    return language;
  }

  // The language of the home's screens, which AI agents get apps' names in,
  // and the core's words are in where no client asked.
  const home = (): Language => (options.enabled ? options.home() : "en");

  return {
    home,
    of: (principal?: Principal | null): Language =>
      options.enabled ? (own(principal) ?? options.home()) : "en",
    typed: (principal: Principal): Language =>
      speechLanguage(own(principal) ?? options.home()),
    forget: (id: string) => preferences.delete(id),
  };
}
