import type { WidgetIcon } from "@meetsanctum/app-sdk";

import type { en } from "./words.en.js";

// What a WMO weather code (Open-Meteo's weather_code) means: the sky, which
// the words modules word, and one of the icons a widget may show; a clear
// night shows the moon. Every code from drizzle on is something falling.

/** A sky, by its entry in the words modules' conditions. */
export type Sky = keyof typeof en.conditions;

type Condition = { sky: Sky; icon: WidgetIcon };

const unknown: Condition = { sky: "unknown", icon: "cloud" };

export function condition(code: number | null, isDay = true): Condition {
  if (code === null) return unknown;
  if (code === 0) {
    return { sky: "clear", icon: isDay ? "sun" : "moon" };
  }
  if (code === 1 || code === 2) {
    return {
      sky: code === 1 ? "mostlyClear" : "partlyCloudy",
      icon: isDay ? "cloud-sun" : "cloud-moon",
    };
  }
  if (code === 3) return { sky: "overcast", icon: "cloud" };
  if (code === 45 || code === 48) return { sky: "fog", icon: "cloud-fog" };
  if (code >= 51 && code <= 55) {
    return { sky: "drizzle", icon: "cloud-drizzle" };
  }
  if (code === 56 || code === 57) {
    return { sky: "freezingDrizzle", icon: "cloud-drizzle" };
  }
  if (code === 61) return { sky: "lightRain", icon: "cloud-rain" };
  if (code === 63) return { sky: "rain", icon: "cloud-rain" };
  if (code === 65) return { sky: "heavyRain", icon: "cloud-rain" };
  if (code === 66 || code === 67) {
    return { sky: "freezingRain", icon: "cloud-rain" };
  }
  if (code === 71) return { sky: "lightSnow", icon: "cloud-snow" };
  if (code === 73) return { sky: "snow", icon: "cloud-snow" };
  if (code === 75) return { sky: "heavySnow", icon: "cloud-snow" };
  if (code === 77) return { sky: "snowGrains", icon: "cloud-snow" };
  if (code >= 80 && code <= 82) {
    return { sky: "showers", icon: "cloud-rain" };
  }
  if (code === 85 || code === 86) {
    return { sky: "snowShowers", icon: "cloud-snow" };
  }
  if (code === 95) return { sky: "thunderstorm", icon: "cloud-lightning" };
  if (code === 96 || code === 99) {
    return { sky: "thunderstormWithHail", icon: "cloud-hail" };
  }
  return unknown;
}

/** Whether something falls under a code: drizzle, rain, snow, showers or a thunderstorm. */
export function isWet(code: number | null) {
  return code !== null && code >= 51 && code <= 99;
}
