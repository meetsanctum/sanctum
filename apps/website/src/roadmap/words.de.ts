import type { Words } from "@meetsanctum/ui-sdk";

import type { en } from "./words.en";

export const de: Words<typeof en> = {
  statusNames: {
    progress: "In Arbeit",
    planning: "In Planung",
    backlog: "Vorgemerkt",
    done: "Erledigt",
  },
  empty: {
    progress: (product) =>
      product
        ? `Für ${product} ist gerade nichts in Arbeit.`
        : "Gerade ist nichts in Arbeit.",
    planning: (product) =>
      product
        ? `Für ${product} ist gerade nichts in Planung.`
        : "Gerade ist nichts in Planung.",
    backlog: (product) =>
      product
        ? `Für ${product} ist nichts vorgemerkt.`
        : "Es ist nichts vorgemerkt.",
  },
};
