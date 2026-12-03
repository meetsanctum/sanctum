import { productName } from "./brand";
import { en as titles } from "./settings-title-words.en";

// What the connection veil says in English while the screen cannot reach
// the home, and Choose another home with its confirmation. A sentence
// given as three parts keeps its middle part on one line:
// [before, kept together, after].

export const en = {
  updating: "Updating",
  updatingLine:
    "Your home is restarting with the new version. This screen comes back by itself.",
  shuttingDown: "Shutting down",
  shuttingDownLine: `${productName} is shutting down. To start it again, unplug its power and plug it back in.`,
  off: `${productName} is off`,
  offLine:
    "To start it again, unplug its power and plug it back in. This screen comes back by itself.",
  restarting: "Restarting",
  restartingLine: `${productName} is starting again. This takes about 2 minutes, and this screen comes back by itself.`,
  /** The home answered with its own certificate, but its dates don't fit the clock. */
  certificate: "Your home's certificate isn't valid right now",
  certificateLine: (home: string) =>
    `${home} answered with its own certificate, but its dates don't fit this device's clock. Usually ${productName}'s clock is wrong after a power cut: this screen comes back by itself once it is set from the internet. Also check this device's date and time.`,
  notAnswering: "Your home is not answering",
  stillLooking: (home: string) =>
    [
      `Still looking for ${home}. Check that this device is on your home `,
      "Wi-Fi",
      ". If your home was set up again, or this device belongs to another home now, choose that one instead.",
    ] as const,
  reconnecting: "Reconnecting",
  reconnectingLine:
    "Your home is not answering right now. This screen comes back by itself once it does.",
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
