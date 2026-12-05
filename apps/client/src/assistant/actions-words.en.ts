import { plural } from "@meetsanctum/app-sdk/words";

// What the chat says in English of what the Assistant did for a request:
// the line above its reply, the list it opens to, and the card it asks back
// with. The words of each thing it did come from the Assistant.

export const en = {
  /** The line while the request runs. */
  working: "Working on it",
  /** What it changed, counting each device and each app's work once. */
  changed: (count: number) =>
    plural("en", count, { one: "Changed # thing", other: "Changed # things" }),
  /** What it only looked at, where it looked at more than one thing. */
  checked: (count: number) =>
    plural("en", count, { one: "Checked # thing", other: "Checked # things" }),
  /** Beside the count, what didn't work. */
  didntWork: (count: number) => `${count} didn't work`,
  /** Where nothing else was done. */
  nothingWorked: (count: number) =>
    plural("en", count, {
      one: "# thing didn't work",
      other: "# things didn't work",
    }),
  /** A fast command's mark, and what it means at the end of its list. */
  fast: "Fast",
  fastDetail: "Done at once, without the AI model",
  /** The time its AI model took to work out what to do. */
  thinking: "Thinking",
  seconds: (count: number) =>
    plural("en", count, { one: "# second", other: "# seconds" }),
  /** For a screen reader: a step that didn't work, and one that's done. */
  failed: "Didn't work",
  done: "Done",
  /** The ask card's button where several answers may be picked. */
  answer: "Done",
};
