import type { Words } from "@meetsanctum/app-sdk/words";
import type { en } from "./adapter-words.en";
export const de: Words<typeof en> = {
  title: "Zigbee-Adapter",
  configure: "Adapter konfigurieren",
  choose: "Adapter auswählen",
  missing: "Schließe einen Zigbee-Adapter an, um zu beginnen.",
  offline: "Nicht verbunden",
  connected: "Verbunden",
  bridgeOffline: "Bridge offline",
  firmware: (revision) => `Firmware ${revision}`,
  selected: "Ausgewählt",
  unavailable: "Der Adapter konnte nicht geprüft werden.",
  checking: "Adapter werden geprüft …",
  refresh: "Erneut suchen",
  select: "USB-Adapter auswählen",
  type: "Adaptertyp",
  chooseType: "Adaptertyp auswählen",
  automatic: "Automatisch",
  advanced: "Erweitert",
  baud: "Baudrate",
  flow: "Hardware-Flusssteuerung",
  yes: "Ein",
  no: "Aus",
  replace: "Adapter ersetzen",
  confirm: "Sichern und ersetzen",
  warning:
    "Zigbee wird angehalten. Vor dem Wechsel wird eine Kopie der Bridge-Daten gespeichert. Je nach Adapter fehlen darin Funkeinstellungen. Du musst deine Geräte möglicherweise erneut koppeln.",
  change: (before, after) => `${before} durch ${after} ersetzen?`,
  restart:
    "Beim Speichern startet die Zigbee-Bridge neu. Deine Geräte sind kurz nicht erreichbar.",
  conflict:
    "Die Adapterauswahl hat sich geändert oder das System ist beschäftigt. Suche vor dem Speichern erneut.",
  failed:
    "Die Änderung konnte nicht bestätigt werden. Prüfe den Adapter und suche erneut.",
  saving: "Wird gespeichert …",
  port: "Serieller Anschluss",
  unplugged: "Schließe diesen Adapter wieder an oder wähle einen Ersatz.",
  notRecognised:
    "Wähle den Adaptertyp nur aus, wenn du weißt, welchen Typ dieses USB-Gerät verwendet.",
};
