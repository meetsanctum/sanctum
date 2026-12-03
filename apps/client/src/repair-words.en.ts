// What repairing a device says in English, and a driver's question's field
// wherever one is asked. A name in them is a device's or its app's; the
// questions' own words are their driver's.

export const en = {
  title: (name: string) => `Repair ${name}`,
  notRepaired: (name: string) => `${name} wasn't repaired`,
  cancel: "Cancel",
  repair: "Repair",
  repairing: "Repairing…",
  checking: "Checking…",
  asking: "Asking…",
  continue: "Continue",
  // Why a repair didn't go through, by its app's name, if known.
  notRunning: (app: string | null) =>
    `${app ?? "Its app"} isn't running, so it can't repair it now.`,
  noTimelyAnswer: (app: string | null) =>
    `${app ?? "Its app"} didn't answer in time. Try again in a moment.`,
  notNeeded: "It doesn't need repairing any more.",
  appFailed: (app: string | null) =>
    `${app ?? "Its app"} ran into a problem. Try again in a moment.`,
  tooMany:
    "Too many devices are being added or repaired at once. Try again in a few minutes.",
  // A question's field.
  timeUp: "Time to enter this code is up.",
  /** The seconds left to answer: "12 s remaining". */
  remaining: (seconds: number) => `${seconds} s remaining`,
};
