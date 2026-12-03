// What a sensor's detail says in English around its readings' charts, and
// what a sensor's day says when it read nothing.

export const en = {
  nothingRead: "Nothing read in the last 24 hours",
  /** The lowest and highest of the last 24 hours: "19.5–22°C in the last 24 hours". */
  rangeOverDay: (range: string) => `${range} in the last 24 hours`,
};
