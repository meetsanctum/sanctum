import { productName } from "./brand";
import { en as titles } from "./settings-title-words.en";

// What the connection veil says in English while the screen cannot reach
// the home, and Choose another home with its confirmation. A sentence
// given as three parts keeps its middle part on one line:
// [before, kept together, after].

export const en = {
  updating: "Updating",
  updatingLine: "This screen comes back by itself.",
  shuttingDown: "Shutting down",
  shuttingDownLine: "To start it again, unplug it and plug it back in.",
  off: `${productName} is off`,
  offLine: "To start it again, unplug it and plug it back in.",
  restarting: "Restarting",
  restartingLine: "Back in about 2 minutes.",
  /**
   * The home answered with its own certificate, but its dates don't fit the
   * clock: usually the host's, wrong after a power cut, which it sets again
   * from the internet by itself.
   */
  certificate: "Certificate not valid",
  certificateLine: "This usually sorts itself out in a few minutes.",
  notAnswering: "Not answering",
  stillLooking: (home: string) =>
    [`Still looking for ${home}. Check this device's `, "Wi-Fi", "."] as const,
  reconnecting: "Reconnecting",
  connecting: "Connecting",
  connectingLine: "Looking for your home.",
  chooseAnother: "Choose another home",
  forgetTitle: "Forget this home?",
  forgetLine: (home: string) =>
    [
      `This device stops looking for ${home}, and you choose a home again. ${home} cannot be reached to sign this device out, so the device stays listed in that home's `,
      `${titles.settings} → ${titles.linkedDevices}`,
      " until someone signs it out there.",
    ] as const,
  notForgotten: (home: string) => `${home} wasn't forgotten`,
  /** Forgetting it changes only this device's storage, which failed. */
  notSaved: "This device couldn't save the change. Try again.",
  cancel: "Cancel",
  forget: "Forget",
};
