// What Apple Home Devices shows in English: its manifest and what adding and
// repairing its devices say. It has no page of its own.

export const en = {
  name: "Apple Home Devices",
  summary: "Brings your Apple TVs and HomePods into your home.",
  devicesReason: "To add your Apple TVs and HomePods and show what they play.",
  findReason: "To find your Apple TVs and HomePods.",
  pairReason:
    "To pair with your Apple TVs and HomePods, control them and see what they play.",

  code: {
    label: "Code on the TV",
    wrongCode: "That code didn't match.",
    /** AirPlay's code, the first. */
    shown: "The TV shows a four-digit code.",
    /** Companion's, the second, which the TV keeps for about 35 seconds. */
    next: "A new code is on the TV.",
    again: "Show a new code",
    expired: "That code had expired. Enter the new one on the TV.",
  },
  addHelp: "Pairing takes two codes from the TV, one after the other.",
  refusals: {
    notAllowed:
      "The TV didn't let Sanctum pair. On the TV, open Settings, then AirPlay and HomeKit, and allow access to everyone on the same network.",
    unreachable:
      "Sanctum can't reach the TV. Check that it's plugged in and on the same network, then add it again.",
    speakerUnreachable:
      "Sanctum can't reach the HomePod. Check that it's plugged in and on the same network, then add it again.",
    speakerAccess:
      "The HomePod didn't let Sanctum connect. In the Home app, open Home Settings, then Speakers & TV, and allow access to anyone on the same network.",
  },
  pairingLost: {
    words: "It's no longer paired with Sanctum",
    help: "Pair it again. The TV shows two codes, one after the other.",
  },
};
