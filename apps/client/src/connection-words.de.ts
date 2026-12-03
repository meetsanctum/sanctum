import type { Words } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import type { en } from "./connection-words.en";
import { de as titles } from "./settings-title-words.de";

// What the connection veil says in German.

export const de: Words<typeof en> = {
  updating: "Wird aktualisiert",
  updatingLine:
    "Dein Zuhause startet mit der neuen Version neu. Dieser Bildschirm kommt von selbst zurück.",
  shuttingDown: "Wird ausgeschaltet",
  shuttingDownLine: `${productName} wird ausgeschaltet. Um es wieder zu starten, trenne es vom Strom und schließe es wieder an.`,
  off: `${productName} ist aus`,
  offLine:
    "Um es wieder zu starten, trenne es vom Strom und schließe es wieder an. Dieser Bildschirm kommt von selbst zurück.",
  restarting: "Wird neu gestartet",
  restartingLine: `${productName} startet neu. Das dauert etwa 2 Minuten, und dieser Bildschirm kommt von selbst zurück.`,
  certificate: "Das Zertifikat deines Zuhauses ist gerade nicht gültig",
  certificateLine: (home) =>
    `${home} hat mit dem eigenen Zertifikat geantwortet, aber dessen Gültigkeit passt nicht zur Uhr dieses Geräts. Meist geht die Uhr von ${productName} nach einem Stromausfall falsch: Dieser Bildschirm kommt von selbst zurück, sobald sie über das Internet gestellt ist. Prüf auch Datum und Uhrzeit dieses Geräts.`,
  notAnswering: "Dein Zuhause antwortet nicht",
  stillLooking: (home) => [
    `${home} wird weiter gesucht. Prüf, ob dieses Gerät mit dem `,
    "WLAN",
    " deines Zuhauses verbunden ist. Wenn dein Zuhause neu eingerichtet wurde oder dieses Gerät jetzt zu einem anderen Zuhause gehört, wähl stattdessen dieses aus.",
  ],
  reconnecting: "Verbindung wird wiederhergestellt",
  reconnectingLine:
    "Dein Zuhause antwortet gerade nicht. Dieser Bildschirm kommt von selbst zurück, sobald es wieder antwortet.",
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
