import type { Words } from "@meetsanctum/app-sdk/words";
import type { en } from "./words.en.js";

export const de: Words<typeof en> = {
  name: "Matter",
  summary:
    "Füge Matter-Steckdosen aus einer anderen App hinzu und schalte sie ein oder aus.",
  devices: "Zeigt deine Steckdosen und ihren aktuellen Zustand an.",
  service:
    "Verwendet Matter Server, um deine Steckdosen zu koppeln und zu steuern.",
  udp: "Sendet Matter-Befehle und empfängt Änderungen über UDP in deinem Heimnetz.",
  ipv6: "Erreicht deine Matter-Steckdosen über IPv6 in deinem Heimnetz.",
  multicast: "Findet Matter-Geräte per Multicast in deinem Heimnetz.",
  waiting: "Warten auf Matter Server",
  addHelp:
    "Aktiviere den Kopplungsmodus in der App, die deine Steckdose steuert, um sie zu teilen.",
  label: "Freigabecode",
  help: "Gib den temporären Code aus der anderen App ein. Wähle in Apple Home in den Einstellungen der Steckdose „Kopplungsmodus aktivieren“. Der aufgedruckte Code funktioniert hier nicht.",
  wrong: "Prüfe den Freigabecode und versuche es erneut.",
  changed:
    "Die Steckdose ist nicht mehr im Kopplungsmodus. Teile sie erneut und wähle sie unter „Gefundene Geräte“ aus.",
  failed:
    "Die Steckdose konnte nicht hinzugefügt werden. Prüfe die Verbindung und versuche es erneut.",
  busy: "Ein anderes Gerät wird hinzugefügt. Versuche es gleich noch einmal.",
  unsupported: "Es werden nur einzeln schaltbare Steckdosen unterstützt.",
  secure:
    "Verwende die Desktop-App oder eine sichere HTTPS-Verbindung, um diese Steckdose hinzuzufügen.",
};
