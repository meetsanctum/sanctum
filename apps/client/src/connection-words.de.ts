import type { Words } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import type { en } from "./connection-words.en";
import { de as titles } from "./settings-title-words.de";

// What the connection veil says in German.

export const de: Words<typeof en> = {
  updating: "Wird aktualisiert",
  updatingLine: "Dieser Bildschirm kommt von selbst zurück.",
  shuttingDown: "Wird ausgeschaltet",
  shuttingDownLine:
    "Um es wieder zu starten, zieh den Stecker und steck ihn wieder ein.",
  off: `${productName} ist aus`,
  offLine:
    "Um es wieder zu starten, zieh den Stecker und steck ihn wieder ein.",
  restarting: "Wird neu gestartet",
  restartingLine: "In etwa 2 Minuten wieder da.",
  certificate: "Zertifikat ungültig",
  certificateLine: "Das erledigt sich meist in wenigen Minuten von selbst.",
  notAnswering: "Keine Antwort",
  stillLooking: (home) => [
    `${home} wird weiter gesucht. Prüf das `,
    "WLAN",
    " dieses Geräts.",
  ],
  reconnecting: "Wird neu verbunden",
  connecting: "Wird verbunden",
  connectingLine: "Dein Zuhause wird gesucht.",
  chooseAnother: "Anderes Zuhause wählen",
  forgetTitle: "Dieses Zuhause vergessen?",
  forgetLine: (home) => [
    `Dieses Gerät sucht nicht mehr nach ${home}, und du wählst erneut ein Zuhause. ${home} ist nicht erreichbar, um dieses Gerät abzumelden. Daher bleibt das Gerät in diesem Zuhause unter `,
    `${titles.settings} → ${titles.linkedDevices}`,
    " aufgeführt, bis es dort jemand abmeldet.",
  ],
  notForgotten: (home) => `${home} wurde nicht vergessen`,
  notSaved:
    "Dieses Gerät konnte die Änderung nicht sichern. Versuch es noch einmal.",
  cancel: "Abbrechen",
  forget: "Vergessen",
};
