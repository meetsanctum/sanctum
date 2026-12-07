import type { Words } from "@meetsanctum/ui-sdk";

import { productName } from "../../../../client/src/brand";
import type { en } from "./words.en";

export const de: Words<typeof en> = {
  title: "Roadmap",
  description: `Was für ${productName} entsteht, was als Nächstes kommt und was erledigt ist.`,
  intro: `Was entsteht, was als Nächstes kommt und was erledigt ist. Pläne ändern sich, während ${productName} wächst.`,
  unavailable:
    "Die Roadmap kann gerade nicht angezeigt werden. Versuch es in ein paar Minuten noch einmal.",
  hearTitle: "Erfahre, wenn etwas erscheint",
  hear: `Trag dich auf der Warteliste ein und erfahre, wie ${productName} wächst. Fehlt etwas?`,
  suggest: "Schlag es auf GitHub vor",
  all: "Alle",
  allProducts: "Alle Produkte",
  show: "Anzeigen",
  product: "Produkt",
  shownLabel: (status, product) => (product ? `${status}, ${product}` : status),
  nothingDone: (product) =>
    product
      ? `Für ${product} ist noch nichts erledigt.`
      : "Noch ist nichts erledigt.",
  alreadyDone: "Was schon erledigt ist, steht unter",
};
