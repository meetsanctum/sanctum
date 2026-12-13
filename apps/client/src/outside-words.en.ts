// The outside temperature's row in Settings → Household, in English.

export const en = {
  title: "Outside temperature",
  hint: "Apps and the Assistant all use this one reading. Choosing a sensor doesn't change what its room shows.",
  weatherHeading: "Weather",
  sensorsHeading: "Temperature sensors",
  forecast: "Forecast for where the home is",
  /** Weather's row while nobody has chosen, which the home follows. */
  forecastDefault: "Forecast for where the home is · default",
  /** With more than one forecast, the place each is for. */
  forecastFor: (place: string) => `Forecast for ${place}`,
  forecastForDefault: (place: string) => `Forecast for ${place} · default`,
  needsLocation: "Weather needs to know where the home is. Set it above.",
  noRoom: "No room",
  none: "None",
  noneDetail: "The home has no outside temperature.",
  noSensors: "No temperature sensors yet",
  /** The source's name, how long ago, and the value as the home writes it. */
  outOfDate: (source: string, ago: string, value: string) =>
    `Out of date. ${source} last reported ${ago}. Until it reports again, apps treat ${value} as out of date.`,
  /** How long ago an out-of-date reading came, in whole days. */
  ago: (days: number) => (days === 1 ? "a day ago" : `${days} days ago`),
  removed: (name: string) =>
    `${name} was removed, so the home has no outside temperature. Choose another source.`,
  keepHistory: "Keep history",
  keepHistoryHint:
    "Keeps Weather's reading once an hour for two years, for charts such as Energy's.",
  history: "History",
  ownHistory: (name: string) => `${name} keeps its own history.`,
  sensorSettings: (name: string) => `${name}'s settings`,
  forgetTitle: "Stop keeping outside temperature history?",
  forgetAbout:
    "This deletes the outside temperatures kept from Weather. Charts in apps start again from now if you turn it back on.",
  cancel: "Cancel",
  deleteHistory: "Delete history",
  notLoaded: "Outside temperature settings couldn’t be loaded",
  loadAgain: "Try again to get the latest settings.",
  retry: "Try again",
  notSaved: "The outside temperature wasn't saved",
};
