// What a sensor's detail says in English around its readings' charts, and
// what a sensor's day says when it read nothing.

export const en = {
  nothingRead: "Nothing read in the last 24 hours",
  /** The lowest and highest of the last 24 hours: "19.5–22°C in the last 24 hours". */
  rangeOverDay: (range: string) => `${range} in the last 24 hours`,
  /**
   * What its foot says of a sensor left out of its room's summaries, by
   * its room or, in none, by the category: "Not counting for Laundry."
   */
  notCounting: (place: string) => `Not counting for ${place}.`,
  /** Opens its Settings → Devices page, where it is changed back. */
  changeInSettings: "Change in Settings",
};
