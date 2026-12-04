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
      "Der Fernseher hat das Koppeln abgelehnt. Öffne auf dem Fernseher Einstellungen, dann AirPlay und HomeKit, und erlaube den Zugriff für alle im selben Netzwerk.",
    unreachable:
      "Der Fernseher ist nicht erreichbar. Prüfe, ob er eingesteckt und im selben Netzwerk ist, und füge ihn dann noch einmal hinzu.",
    speakerUnreachable:
      "Der HomePod ist nicht erreichbar. Prüfe, ob er eingesteckt und im selben Netzwerk ist, und füge ihn dann noch einmal hinzu.",
    speakerAccess:
      "Der HomePod hat die Verbindung abgelehnt. Tippe in der Home-App auf „Mehr“, dann auf „Einstellungen des Zuhauses“ und „Lautsprecher & TV“. Wähle „Alle im selben Netzwerk“.",
  },
  pairingLost: {
    words: "Der Fernseher ist nicht mehr gekoppelt",
    help: "Kopple es noch einmal. Der Fernseher zeigt zwei Codes nacheinander.",
  },
};
