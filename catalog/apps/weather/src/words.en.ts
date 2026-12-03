// What Weather says in English: in its manifest, on its card for
// dashboards and on its own page. Numbers, temperatures and times come
// written as the screen writes them; {high}, {low} and {rain} in the card's
// lines are values the shell writes.

export const en = {
  // Its manifest.
  name: "Weather",
  summary: "The forecast and sun times for where your home is.",
  locationReason: "To get the forecast and sun times there.",
  netReason:
    "Only your home's location and time zone are sent, to get the forecast.",
  /** What its sun and forecast are called: they are the home's. */
  home: "Home",

  /** The sky, as a WMO weather code says it, on its own or starting a sentence. */
  conditions: {
    clear: "Clear",
    mostlyClear: "Mostly clear",
    partlyCloudy: "Partly cloudy",
    overcast: "Overcast",
    fog: "Fog",
    drizzle: "Drizzle",
    freezingDrizzle: "Freezing drizzle",
    lightRain: "Light rain",
    rain: "Rain",
    heavyRain: "Heavy rain",
    freezingRain: "Freezing rain",
    lightSnow: "Light snow",
    snow: "Snow",
    heavySnow: "Heavy snow",
    snowGrains: "Snow grains",
    showers: "Showers",
    snowShowers: "Snow showers",
    thunderstorm: "Thunderstorm",
    thunderstormWithHail: "Thunderstorm with hail",
    unknown: "Unknown",
  },
  /** The same sky later in a sentence: "Dry until 13:00, then showers." */
  laterConditions: {
    clear: "clear",
    mostlyClear: "mostly clear",
    partlyCloudy: "partly cloudy",
    overcast: "overcast",
    fog: "fog",
    drizzle: "drizzle",
    freezingDrizzle: "freezing drizzle",
    lightRain: "light rain",
    rain: "rain",
    heavyRain: "heavy rain",
    freezingRain: "freezing rain",
    lightSnow: "light snow",
    snow: "snow",
    heavySnow: "heavy snow",
    snowGrains: "snow grains",
    showers: "showers",
    snowShowers: "snow showers",
    thunderstorm: "thunderstorm",
    thunderstormWithHail: "thunderstorm with hail",
    unknown: "unknown",
  },

  // The card: the sky now with today's high and low, and its chance of rain
  // where the forecast has one.
  skyHighLowRain: (sky: string) => `${sky} · H {high} L {low} · {rain} rain`,
  skyHighLow: (sky: string) => `${sky} · H {high} L {low}`,
  noForecast: "No forecast yet.",
  sunrise: "Sunrise",
  sunset: "Sunset",
  noSunriseOrSunset: "The sun neither rises nor sets today.",

  // The page.
  startsWithLocation:
    "Weather starts once the home’s location is set in Settings.",
  now: "Now",
  nextHours: "Next 24 hours",
  nextDays: "Next 10 days",
  today: "Today",
  sun: "Sun",
  /** The weather now: "Feels like 10° · High 14° · Low 6°". */
  feelsHighLow: (feels: string, high: string, low: string) =>
    `Feels like ${feels} · High ${high} · Low ${low}`,
  /** Before a day's temperatures, for a screen reader. */
  low: "Low",
  high: "High",
  /** The line through the next hours' temperatures, for a screen reader. */
  temperaturesOverHours: (from: string, to: string) =>
    `Temperatures over these hours, from ${from} to ${to}`,
  /** After a percentage, for a screen reader: "80% chance of rain or snow". */
  chanceOfRainOrSnow: "chance of rain or snow",

  // The rest of the day in one sentence.
  fallsForTheDay: (sky: string) => `${sky} for the rest of the day.`,
  fallsOnAndOffForTheDay: (sky: string) =>
    `${sky} on and off for the rest of the day.`,
  fallsUntil: (sky: string, time: string) => `${sky} until ${time}, then dry.`,
  fallsOnAndOffUntil: (sky: string, time: string) =>
    `${sky} on and off until ${time}, then dry.`,
  /** The sky from laterConditions. */
  dryUntil: (time: string, sky: string) => `Dry until ${time}, then ${sky}.`,
  dryForTheDay: (sky: string) => `${sky} and dry for the rest of the day.`,

  // Today's measures, each a card with a line under its number.
  rain: "Rain",
  snow: "Snow",
  wind: "Wind",
  uvIndex: "UV index",
  humidity: "Humidity",
  fallsUntilTime: (time: string) => `Until ${time}`,
  fallsAllDay: "Rest of the day",
  fallsFromTime: (time: string) => `From ${time}`,
  noMoreToday: "No more today",
  noneToday: "None today",
  /** Where the wind comes from. */
  directions: {
    north: "North",
    northEast: "North-east",
    east: "East",
    southEast: "South-east",
    south: "South",
    southWest: "South-west",
    west: "West",
    northWest: "North-west",
  },
  /** The same as a compass writes it, beside the gusts. */
  points: {
    north: "N",
    northEast: "NE",
    east: "E",
    southEast: "SE",
    south: "S",
    southWest: "SW",
    west: "W",
    northWest: "NW",
  },
  pointAndGusts: (point: string, gusts: number) => `${point}, gusts ${gusts}`,
  gusts: (gusts: number) => `Gusts ${gusts}`,
  /** The UV index, by the day's highest, as the World Health Organization words its levels. */
  uvLowAllDay: "Low all day",
  uvUpTo: {
    moderate: "Up to moderate",
    high: "Up to high",
    veryHigh: "Up to very high",
    extreme: "Up to extreme",
  },
  dewPoint: (temperature: string) => `Dew point ${temperature}`,

  // The sun's card.
  sunriseAndSunset: (sunrise: string, sunset: string) =>
    `Sunrise ${sunrise} · Sunset ${sunset}`,
  /** Where the sun is on its arc, for a screen reader. */
  sunIsUp: (percent: string) =>
    `The sun is up, ${percent} of the way from sunrise to sunset`,
  sunHasNotRisen: "The sun has not risen yet",
  sunHasSet: "The sun has set",
  /** From sunrise to sunset: "9 h 17 min of daylight". */
  daylight: (minutes: number) =>
    `${Math.floor(minutes / 60)} h ${minutes % 60} min of daylight`,

  // When the forecast was fetched, and by whom.
  updatedAt: (time: string) => `Updated ${time}`,
  updatedOn: (day: string, time: string) => `Updated ${day}, ${time}`,
  byOpenMeteo: "Forecast by Open-Meteo",
};
