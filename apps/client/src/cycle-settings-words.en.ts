import { number } from "@meetsanctum/app-sdk/words";

// What a washing machine's, a dryer's or a dishwasher's Running and finished
// settings say in English, from its menu in Settings → Devices. A name in
// them is the device's, as the household has it.

const watts = (value: number) =>
  `${number("en", value, { maximumFractionDigits: value < 10 ? 1 : 0 })} W`;

export const en = {
  title: "Running and finished",
  /** What it is for, by the machine's name. */
  about: (name: string) => `When ${name} counts as running and as finished.`,
  /** What its plug draws now, after what it is for: "It draws 3 W now." */
  drawsNow: (value: number) => `It draws ${watts(value)} now.`,
  startWatts: "Running above",
  startHint: "It counts as running after a minute above this.",
  finishWatts: "Finished below",
  finishHint: "Keep it above what it draws while idle.",
  /** A line it set itself, a little above what it draws while idle. */
  finishLearnt: "Set a little above what it draws while idle.",
  finishForMs: "Finished after",
  finishForHint:
    "How long it stays below before it counts as finished. Longer than any pause in its cycle.",
  watts,
  minutes: (minutes: number) => `${number("en", minutes)} min`,
  useDefaults: "Use defaults",
  done: "Done",
  sending: "Sending…",
  // What a screen reader hears once a change is kept.
  /** By the setting's name and its value: "Finished after is 10 min". */
  set: (setting: string, value: string) => `${setting} is ${value}`,
  defaultsSet: "Back to its own defaults",
};
