import {
  sunDay,
  sunTimes,
  type HomeLocation,
  type SunDay as SunTimesDay,
} from "@meetsanctum/app-sdk";

import { shifted, type CurveSettings, type SunDay } from "./curve.js";

// The sun on the home's day, from app-sdk's sunTimes and where the home is:
// the same times as Weather's `sun` entity, so natural light agrees with it
// without needing it. They are the home's own day's, whatever the host's
// time zone, and count the home's elevation.

export type HomeSun = SunDay & {
  /** The home's date, such as 2026-10-29. */
  date: string;
  timeZone: string;
};

/**
 * Today's sunrise, sunset and solar noon at the home, or null on a day
 * without both, as in a polar summer or winter, when lights are left alone.
 */
export function sunToday(location: HomeLocation, now: Date): HomeSun | null {
  return homeSunOf(location, sunDay(sunTimes(location, now)));
}

/**
 * The day whose sun the curve follows now: the one whose sunrise and sunset,
 * with the curve's offsets, hold this moment. Far north in summer a sunset,
 * or a later sunset offset, can fall after midnight: the evening runs on to
 * it rather than turning to night at midnight, and a sunrise moved before
 * midnight starts the morning there. Where two days hold it, as when both
 * offsets stretch the day near a polar summer, the newer day's morning wins
 * over the older day's evening. Where none does, it is night, on today's.
 */
export function sunFollowed(
  location: HomeLocation,
  curve: CurveSettings,
  now: Date,
): HomeSun | null {
  const times = sunTimes(location, now);
  const at = now.getTime();
  const holding = times.days
    .map((day) => homeSunOf(location, day))
    .filter((day): day is HomeSun => {
      if (!day) return false;
      const { sunrise, sunset } = shifted(curve, day);
      return sunrise < at && at < sunset;
    });
  return holding.at(-1) ?? homeSunOf(location, sunDay(times));
}

function homeSunOf(
  location: HomeLocation,
  day: SunTimesDay | undefined,
): HomeSun | null {
  if (!day?.sunrise || !day.sunset) {
    return null;
  }
  return {
    date: day.date,
    timeZone: location.timeZone,
    sunrise: new Date(day.sunrise),
    sunset: new Date(day.sunset),
    solarNoon: new Date(day.solarNoon),
  };
}
