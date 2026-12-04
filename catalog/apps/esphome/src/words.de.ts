import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./words.en.js";

// What ESPHome shows in German. Where to find a key stays in ESPHome's own
// words, as a configuration file writes it.

const fromConfiguration = "unter api: encryption: key";

export const de: Words<typeof en> = {
  name: "ESPHome",
  summary:
    "Bindet Lichter, Steckdosen, Sensoren, Taster und Lautsprecher mit ESPHome ein.",
  devicesReason:
    "Um deine ESPHome-Geräte hinzuzufügen und zu zeigen, was sie gerade tun.",
  findReason: "Um deine ESPHome-Geräte zu finden.",
  lanReason: "Um sie zu steuern und ihre Sensoren auszulesen.",
  actions: {
    device: "Gerät",
    speaker: "Smarter Lautsprecher",
    changeRing: "Leuchtring ändern",
    changedRing: "Leuchtring geändert",
  },
  pageTitle: "ESPHome",

  problems: {
    keyMismatch: {
      words: "Sein Verschlüsselungsschlüssel passt nicht",
      help: `Sein Schlüssel hat sich geändert, etwa weil es mit einer neuen Konfiguration geflasht wurde. Gib den Schlüssel aus dieser Konfiguration ein, ${fromConfiguration}.`,
    },
    keyAdded: {
      words: "Es hat jetzt einen Verschlüsselungsschlüssel",
      help: `Es wurde mit einer Konfiguration geflasht, die einen hat. Gib den Schlüssel aus dieser Konfiguration ein, ${fromConfiguration}.`,
    },
    notEncrypted: {
      words: "Es ist nicht verschlüsselt",
      help: "Gib ihm erst einen Einrichtungsschlüssel ohne Verschlüsselung, dann verschlüsselt seinen eigenen.",
    },
    keyLost: {
      words: "Es hat seinen Schlüssel verloren, etwa nach einem Zurücksetzen",
      help: "Gib ihm einen neuen Schlüssel, wie beim Hinzufügen.",
    },
  },
  key: {
    label: "Verschlüsselungsschlüssel",
    help: `Aus seiner Konfiguration, ${fromConfiguration}.`,
    wrongKey: `Dieser Schlüssel passt nicht. Kopiere ihn noch einmal aus seiner Konfiguration, ${fromConfiguration}.`,
  },
  addHelp:
    "Es ist verschlüsselt, daher braucht das Hinzufügen seinen Schlüssel.",
  refusals: {
    notWaiting:
      "Es wartet nicht mehr auf einen Schlüssel. Schalte es aus und wieder ein und füge es dann hinzu.",
    keyChanged: `Es hat jetzt einen anderen Schlüssel. Füge es noch einmal mit dem Schlüssel aus seiner Konfiguration hinzu, ${fromConfiguration}.`,
    hasKey:
      "Es hat schon einen Verschlüsselungsschlüssel. Gib ihn ein, oder entferne es aus der App, die ihm einen gegeben hat, und füge es dann hier hinzu.",
    changed:
      "Es hat anders geantwortet als zuvor. Prüfe, was es jetzt meldet, und füge es dann hinzu.",
  },

  connection: {
    title: "Wie es verbunden ist",
    didntLoad: "Wie es verbunden ist, wurde nicht geladen",
    didntLoadHelp: "Schließe seine Details und öffne sie noch einmal.",
    address: "Adresse",
    connection: "Verbindung",
    encrypted: "Verschlüsselt",
    notEncrypted: "Nicht verschlüsselt",
    firmware: "Firmware",
    version: (version) => `ESPHome ${version}`,
    wifi: "WLAN",
    signal: {
      good: (dBm) => `Gut, ${dBm}`,
      fair: (dBm) => `Mittel, ${dBm}`,
      weak: (dBm) => `Schwach, ${dBm}`,
    },
    alsoHas: (things) =>
      `Es hat auch ${things}, was diese App nicht in dein Zuhause bringt.`,
  },

  ring: {
    title: "Leuchtring",
    glow: "Beim Warten leuchten",
    glowDetail:
      "Sonst leuchtet er nur, während der Lautsprecher beschäftigt ist",
    colour: "Farbe",
    colours: {
      skyBlue: "Himmelblau",
      warmWhite: "Warmweiß",
      green: "Grün",
      orange: "Orange",
      pink: "Pink",
      purple: "Lila",
    },
    brightness: "Helligkeit",
    note: "In seiner Farbe und Helligkeit leuchtet er auch, während der Lautsprecher zuhört und antwortet.",
    didntChange: "Sein Leuchtring wurde nicht geändert",
    didntChangeHelp:
      "ESPHome konnte ihn nicht ändern. Versuche es gleich noch einmal.",
  },
};
