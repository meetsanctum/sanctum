import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./words.en.js";

// What Weather says in German.

export const de: Words<typeof en> = {
  name: "Wetter",
  summary:
    "Die Vorhersage und die Sonnenzeiten für den Standort deines Zuhauses.",
  locationReason: "Um dort die Vorhersage und die Sonnenzeiten abzurufen.",
  netReason:
    "Für die Vorhersage werden nur Standort und Zeitzone deines Zuhauses gesendet.",
  home: "Zuhause",

  conditions: {
    clear: "Klar",
    mostlyClear: "Überwiegend klar",
    partlyCloudy: "Teilweise bewölkt",
    overcast: "Bedeckt",
    fog: "Nebel",
    drizzle: "Nieselregen",
    freezingDrizzle: "Gefrierender Nieselregen",
    lightRain: "Leichter Regen",
    rain: "Regen",
    heavyRain: "Starker Regen",
    freezingRain: "Gefrierender Regen",
    lightSnow: "Leichter Schneefall",
    snow: "Schneefall",
    heavySnow: "Starker Schneefall",
    snowGrains: "Schneegriesel",
    showers: "Schauer",
    snowShowers: "Schneeschauer",
    thunderstorm: "Gewitter",
    thunderstormWithHail: "Gewitter mit Hagel",
    unknown: "Unbekannt",
  },
  laterConditions: {
    clear: "klar",
    mostlyClear: "überwiegend klar",
    partlyCloudy: "teilweise bewölkt",
    overcast: "bedeckt",
    fog: "Nebel",
    drizzle: "Nieselregen",
    freezingDrizzle: "gefrierender Nieselregen",
    lightRain: "leichter Regen",
    rain: "Regen",
    heavyRain: "starker Regen",
    freezingRain: "gefrierender Regen",
    lightSnow: "leichter Schneefall",
    snow: "Schneefall",
    heavySnow: "starker Schneefall",
    snowGrains: "Schneegriesel",
    showers: "Schauer",
    snowShowers: "Schneeschauer",
    thunderstorm: "Gewitter",
    thunderstormWithHail: "Gewitter mit Hagel",
    unknown: "unbekannt",
  },

  skyHighLowRain: (sky) => `${sky} · H {high} T {low} · {rain} Regen`,
  skyHighLow: (sky) => `${sky} · H {high} T {low}`,
  noForecast: "Noch keine Vorhersage.",
  sunrise: "Sonnenaufgang",
  sunset: "Sonnenuntergang",
  noSunriseOrSunset: "Die Sonne geht heute weder auf noch unter.",

  startsWithLocation:
    "Wetter startet, sobald du den Standort deines Zuhauses in den Einstellungen festgelegt hast.",
  now: "Jetzt",
  nextHours: "Nächste 24 Stunden",
  nextDays: "Nächste 10 Tage",
  today: "Heute",
  sun: "Sonne",
  feelsHighLow: (feels, high, low) =>
    `Gefühlt ${feels} · Höchstwert ${high} · Tiefstwert ${low}`,
  low: "Tiefstwert",
  high: "Höchstwert",
  temperaturesOverHours: (from, to) =>
    `Temperaturen in diesen Stunden, von ${from} bis ${to}`,
  chanceOfRainOrSnow: "Wahrscheinlichkeit für Regen oder Schnee",

  fallsForTheDay: (sky) => `${sky} für den Rest des Tages.`,
  fallsOnAndOffForTheDay: (sky) =>
    `${sky} mit Unterbrechungen für den Rest des Tages.`,
  fallsUntil: (sky, time) => `${sky} bis ${time}, danach trocken.`,
  fallsOnAndOffUntil: (sky, time) =>
    `${sky} mit Unterbrechungen bis ${time}, danach trocken.`,
  dryUntil: (time, sky) => `Trocken bis ${time}, danach ${sky}.`,
  dryForTheDay: (sky) => `${sky} und trocken für den Rest des Tages.`,

  rain: "Regen",
  snow: "Schnee",
  wind: "Wind",
  uvIndex: "UV-Index",
  humidity: "Luftfeuchtigkeit",
  fallsUntilTime: (time) => `Bis ${time}`,
  fallsAllDay: "Bis Tagesende",
  fallsFromTime: (time) => `Ab ${time}`,
  noMoreToday: "Heute nichts mehr",
  noneToday: "Heute trocken",
  directions: {
    north: "Nord",
    northEast: "Nordost",
    east: "Ost",
    southEast: "Südost",
    south: "Süd",
    southWest: "Südwest",
    west: "West",
    northWest: "Nordwest",
  },
  points: {
    north: "N",
    northEast: "NO",
    east: "O",
    southEast: "SO",
    south: "S",
    southWest: "SW",
    west: "W",
    northWest: "NW",
  },
  pointAndGusts: (point, gusts) => `${point}, Böen ${gusts}`,
  gusts: (gusts) => `Böen ${gusts}`,
  uvLowAllDay: "Den ganzen Tag niedrig",
  uvUpTo: {
    moderate: "Bis mäßig",
    high: "Bis hoch",
    veryHigh: "Bis sehr hoch",
    extreme: "Bis extrem",
  },
  dewPoint: (temperature) => `Taupunkt ${temperature}`,

  sunriseAndSunset: (sunrise, sunset) =>
    `Sonnenaufgang ${sunrise} · Sonnenuntergang ${sunset}`,
  sunIsUp: (percent) =>
    `Die Sonne ist aufgegangen und hat ${percent} ihres Wegs bis zum Sonnenuntergang zurückgelegt`,
  sunHasNotRisen: "Die Sonne ist noch nicht aufgegangen",
  sunHasSet: "Die Sonne ist untergegangen",
  daylight: (minutes) =>
    `${Math.floor(minutes / 60)} Std. ${minutes % 60} Min. Tageslicht`,

  updatedAt: (time) => `Aktualisiert um ${time}`,
  updatedOn: (day, time) => `Aktualisiert am ${day} um ${time}`,
  byOpenMeteo: "Vorhersage von Open-Meteo",
};
