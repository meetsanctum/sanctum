import { plural, type Words } from "@meetsanctum/app-sdk/words";
import { deviceWords } from "@meetsanctum/app-sdk";
import type { en } from "./driver-words.en";

export const de: Words<typeof en> = {
  rooms: (n) => plural("de", n, { one: "in # Raum", other: "in # Räumen" }),
  connected: (n, total) =>
    n === total ? `Alle ${n} verbunden` : `${n} von ${total} online`,
  oneConnected: "Verbunden",
  setup: "Erstes Gerät hinzufügen",
  join: "Wähle „Geräte hinzufügen“ und versetze dein Gerät in den Kopplungsmodus. Du hast vier Minuten Zeit.",
  find: "Verbinde dein Gerät mit dem Netzwerk dieses Zuhauses und wähle „Geräte hinzufügen“.",
  attention: "Handlungsbedarf",
  firmware: "Firmware",
  versions: (n) => plural("de", n, { one: "# Version", other: "# Versionen" }),
  batteries: (n) =>
    plural("de", n, {
      one: "# Gerät mit Batterie",
      other: "# Geräte mit Batterie",
    }),
  lowest: (n) => `Niedrigster gemeldeter Ladestand · ${n} %`,
  battery: "Batterien",
  updates: "Firmware-Updates",
  updateNotice: "Firmware-Updates",
  found: (n) =>
    plural("de", n, {
      one: "# neues Gerät gefunden",
      other: "# neue Geräte gefunden",
    }),
  review: "Geräte ansehen",
  network: "Zigbee-Netzwerk",
  type: (type) =>
    type === "smart-speaker"
      ? "Smarte Lautsprecher"
      : type === "other-stays-on"
        ? "Immer eingeschaltete Geräte"
        : (deviceWords("de", type).noun?.plural ?? "Unbekannte Geräte"),
};
