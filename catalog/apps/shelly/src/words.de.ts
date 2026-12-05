import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./words.en.js";

// What Shelly shows in German.

const whereSet = "in der Shelly-App oder auf der eigenen Webseite des Geräts";

export const de: Words<typeof en> = {
  name: "Shelly",
  summary:
    "Bringt deine Shelly-Thermostate, -Schalter und -Sensoren in dein Zuhause.",
  devicesReason:
    "Um deine Shelly-Geräte hinzuzufügen und zu zeigen, was sie tun.",
  findReason: "Um deine Shelly-Geräte zu finden.",
  lanReason: "Um sie zu steuern und ihre Sensoren zu lesen.",

  password: {
    label: "Passwort",
    help: `Das Passwort, das ${whereSet} gesetzt ist.`,
    wrongPassword: "Dieses Passwort hat nicht funktioniert.",
  },
  addHelp: "Nur ein Gerät mit Passwort fragt beim Hinzufügen etwas.",
  refusals: {
    changed:
      "An seiner Adresse hat ein anderes Gerät geantwortet. Füge es noch einmal hinzu, sobald es neu gefunden ist.",
  },
  problems: {
    password: {
      words: "Sein Passwort fehlt oder funktioniert nicht mehr",
      help: `Sein Passwort hat sich geändert oder wurde gesetzt. Gib das Passwort ein, das ${whereSet} gesetzt ist.`,
    },
  },
};
