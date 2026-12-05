// What Shelly shows in English: its manifest and what adding and repairing
// its devices say. It has no page of its own.

const whereSet = "in the Shelly app or on the device's own web page";

export const en = {
  name: "Shelly",
  summary:
    "Brings your Shelly thermostats, switches and sensors into your home.",
  devicesReason: "To add your Shelly devices and show what they're doing.",
  findReason: "To find your Shelly devices.",
  lanReason: "To control them and read their sensors.",

  password: {
    label: "Password",
    help: `The password set for it ${whereSet}.`,
    wrongPassword: "That password didn't work.",
  },
  addHelp: "Only a device with a password asks anything as it's added.",
  refusals: {
    changed:
      "Another device answered at its address. Add it again once it's found anew.",
  },
  problems: {
    password: {
      words: "It asks for a password Sanctum doesn't have",
      help: `Its password changed, or one was set. Enter the password set for it ${whereSet}.`,
    },
  },
};
