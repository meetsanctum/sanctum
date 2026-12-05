import { plural, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./actions-words.en";

// What the chat says in German of what the Assistant did for a request, in
// the glossary's terms.

export const de: Words<typeof en> = {
  working: "Wird erledigt",
  changed: (count) =>
    plural("de", count, { one: "# Ding geändert", other: "# Dinge geändert" }),
  checked: (count) =>
    plural("de", count, {
      one: "# Ding nachgesehen",
      other: "# Dinge nachgesehen",
    }),
  didntWork: (count) =>
    plural("de", count, {
      one: "# hat nicht geklappt",
      other: "# haben nicht geklappt",
    }),
  nothingWorked: (count) =>
    plural("de", count, {
      one: "# Ding hat nicht geklappt",
      other: "# Dinge haben nicht geklappt",
    }),
  fast: "Schnellbefehl",
  fastDetail: "Sofort erledigt, ohne das KI-Modell",
  thinking: "Nachdenken",
  seconds: (count) =>
    plural("de", count, { one: "# Sekunde", other: "# Sekunden" }),
  failed: "Hat nicht geklappt",
  done: "Erledigt",
  answer: "Fertig",
};
