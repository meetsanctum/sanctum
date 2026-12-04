import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./words.en.js";

// What Apple Home Devices shows in German. The TV's and the Home app's
// settings are named as Apple's German names them.

export const de: Words<typeof en> = {
  name: "Apple-Home-Geräte",
  summary: "Bringt deine Apple TVs und HomePods in dein Zuhause.",
  devicesReason:
    "Um deine Apple TVs und HomePods hinzuzufügen und zu zeigen, was sie abspielen.",
  findReason: "Um deine Apple TVs und HomePods zu finden.",
  pairReason:
    "Um deine Apple TVs und HomePods zu koppeln, zu steuern und zu sehen, was läuft.",

  code: {
    label: "Code auf dem Fernseher",
    wrongCode: "Dieser Code passt nicht.",
    shown: "Der Fernseher zeigt einen vierstelligen Code.",
    next: "Auf dem Fernseher steht ein neuer Code.",
    again: "Neuen Code zeigen",
    expired:
      "Dieser Code war abgelaufen. Gib den neuen Code vom Fernseher ein.",
  },
  addHelp: "Zum Koppeln braucht es zwei Codes vom Fernseher, nacheinander.",
  refusals: {
    notAllowed:
      "Der Fernseher hat das Koppeln mit Sanctum nicht erlaubt. Öffne auf dem Fernseher Einstellungen, dann AirPlay und HomeKit, und erlaube den Zugriff für alle im selben Netzwerk.",
    unreachable:
      "Sanctum erreicht den Fernseher nicht. Prüfe, ob er eingesteckt und im selben Netzwerk ist, und füge ihn dann noch einmal hinzu.",
    speakerUnreachable:
      "Sanctum erreicht den HomePod nicht. Prüfe, ob er eingesteckt und im selben Netzwerk ist, und füge ihn dann noch einmal hinzu.",
    speakerAccess:
      "Der HomePod hat Sanctum keine Verbindung erlaubt. Öffne in der Home-App die Einstellungen des Zuhauses, dann Lautsprecher & TV, und erlaube den Zugriff für alle im selben Netzwerk.",
  },
  pairingLost: {
    words: "Es ist nicht mehr mit Sanctum gekoppelt",
    help: "Kopple es noch einmal. Der Fernseher zeigt zwei Codes nacheinander.",
  },
};
