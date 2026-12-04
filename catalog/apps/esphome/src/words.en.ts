// What ESPHome shows in English: its manifest, what its devices' problems
// and questions say, and its page in their detail.

const fromConfiguration = "under api: encryption: key";

export const en = {
  name: "ESPHome",
  summary:
    "Brings your ESPHome lights, plugs, sensors, buttons and speakers into your home.",
  devicesReason: "To add your ESPHome devices and show what they're doing.",
  findReason: "To find your ESPHome devices.",
  lanReason: "To control them and read their sensors.",
  actions: {
    device: "Device",
    speaker: "Smart speaker",
    changeRing: "Change its ring",
    changedRing: "Changed its ring",
  },
  pageTitle: "ESPHome",

  problems: {
    keyMismatch: {
      words: "Its encryption key doesn't match",
      help: `Its key changed, as when it's flashed with a new configuration. Enter the key from that configuration, ${fromConfiguration}.`,
    },
    keyAdded: {
      words: "It has an encryption key now",
      help: `It was flashed with a configuration that has one. Enter the key from that configuration, ${fromConfiguration}.`,
    },
    notEncrypted: {
      words: "It isn't encrypted",
      help: "Give it a setup key without encryption, then its own key encrypted.",
    },
    keyLost: {
      words: "It lost its key, as when it's reset",
      help: "Give it a new key, as when it was added.",
    },
  },
  key: {
    label: "Encryption key",
    help: `From its configuration, ${fromConfiguration}.`,
    wrongKey: `That key doesn't match. Copy it again from its configuration, ${fromConfiguration}.`,
  },
  addHelp: "It's encrypted, so adding it takes its key.",
  refusals: {
    notWaiting:
      "It stopped waiting for a key. Turn it off and on again, then add it.",
    keyChanged: `It has another key now. Add it again with the key from its configuration, ${fromConfiguration}.`,
    hasKey:
      "It has an encryption key already. Enter it, or remove it from the app that gave it one, then add it here.",
    changed:
      "It answered differently from before. Check what it says now, then add it.",
  },

  connection: {
    title: "How it's connected",
    didntLoad: "How it's connected didn't load",
    didntLoadHelp: "Close its detail and open it again.",
    address: "Address",
    connection: "Connection",
    encrypted: "Encrypted",
    notEncrypted: "Not encrypted",
    firmware: "Firmware",
    version: (version: string) => `ESPHome ${version}`,
    wifi: "Wi-Fi",
    /** A Wi-Fi signal in words, followed by its strength in dBm. */
    signal: {
      good: (dBm: string) => `Good, ${dBm}`,
      fair: (dBm: string) => `Fair, ${dBm}`,
      weak: (dBm: string) => `Weak, ${dBm}`,
    },
    /** What the device has that the app doesn't bring in, as a list. */
    alsoHas: (things: string) =>
      `It also has ${things}, which this app doesn't bring into your home.`,
  },

  ring: {
    title: "Ring",
    glow: "Glow while waiting",
    glowDetail: "Otherwise it lights only while it's busy",
    colour: "Colour",
    colours: {
      skyBlue: "Sky blue",
      warmWhite: "Warm white",
      green: "Green",
      orange: "Orange",
      pink: "Pink",
      purple: "Purple",
    },
    brightness: "Brightness",
    note: "Its colour and brightness are also those it shows while it listens and answers.",
    didntChange: "Its ring didn't change",
    didntChangeHelp: "ESPHome couldn't change it. Try again in a moment.",
  },
};
