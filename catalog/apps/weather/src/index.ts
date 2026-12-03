import {
  defineApp,
  forecastType,
  netPermission,
  placesLocationPermission,
  sunType,
} from "@meetsanctum/app-sdk";

import { weatherCard } from "./card.js";
import { openMeteoHost } from "./forecast.js";
import { createWeather, type WeatherOptions } from "./weather.js";
import { inEachLanguage } from "./words.js";

// Weather: the sun and the forecast for where the home is, which it brings
// to the home as the standard `sun` and `weather.forecast` entities, and its
// card for dashboards, which the shell draws from what Weather works out
// (card.ts). It reads the home's location from the core and reaches only
// Open-Meteo, and nothing until someone has set the location. The shell
// writes the card's temperatures in the home's unit, which the household
// sets in Settings → Household. Its own page is in ./ui, which opens in a
// frame the core serves. Its words, in English and German, are in its
// words modules (words.ts).

export { weatherCard } from "./card.js";
export type { WeatherOptions } from "./weather.js";

/** The app, with timings a test may shorten. */
export function createWeatherApp(options: WeatherOptions = {}) {
  let running: ReturnType<typeof createWeather> | undefined;

  return defineApp({
    id: "sanctum.weather",
    name: inEachLanguage((words) => words.name),
    // 0.4.0: the forecast hour by hour, with how the air feels, its
    // humidity, the wind, the UV index and what falls each day.
    // 0.5.0: in German too, its card and its entities' names included.
    version: "0.5.0",
    core: "^2.2.0",
    summary: inEachLanguage((words) => words.summary),
    icon: { glyph: "cloud-sun", color: "sky" },
    pages: ["main"],
    permissions: [
      {
        id: placesLocationPermission,
        reason: inEachLanguage((words) => words.locationReason),
        needed: true,
      },
      {
        id: netPermission(openMeteoHost),
        reason: inEachLanguage((words) => words.netReason),
        needed: true,
      },
    ],
    provides: {
      entities: [sunType, forecastType],
      widgets: [weatherCard],
    },
    migrations: "migrations",
    actions: [],
    events: [],
    async start(ctx) {
      running = createWeather(ctx, options);
      await running.start();
    },
    async resume() {
      running?.resume();
    },
    async stop() {
      running?.stop();
      running = undefined;
    },
  });
}

export default createWeatherApp();
