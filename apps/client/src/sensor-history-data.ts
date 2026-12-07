import type {
  DeviceStatistics,
  HistoryField,
  HistoryStatistic,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { LineSpan, WeekRange } from "@meetsanctum/ui-sdk/charts";

import { dayMs } from "./device-history-data";

// What a sensor's detail charts, from core History's roll-ups: the last 24
// hours as a line through each 5 minutes' mean, broken where nothing was
// known, and the last 7 days as each day's lowest and highest, from the
// hourly roll-ups. What it reads now carries each to now, since the last 5
// minutes or hour have not been rolled up yet. Values are in the measure's
// standard unit; the page converts temperatures as it draws. A thermostat's
// day adds when it heated and cooled, as spans behind the line, and the
// targets it heated and cooled to while it used them, as lines held from
// each value to the next.

const fiveMinutes = 5 * 60_000;
type DayStatistics = Pick<DeviceStatistics, "fields" | "to">;

/** One reading on the day's line: a 5 minutes' mean at its middle, or what it reads now. */
export type Point = { at: number; value: number };

/** The last 24 hours: the line in its runs, and the lowest and highest it read. */
export type DayLine = {
  runs: Point[][];
  min: number | null;
  max: number | null;
};

const statisticsOf = (
  statistics: Pick<DeviceStatistics, "fields"> | null,
  field: HistoryField = "value",
) => statistics?.fields[field] ?? [];

// Only a completed period covered by the snapshot can be missing.
const rolledThrough = (statistics: DayStatistics | null, now: number) => {
  const through = statistics ? Math.min(now, Date.parse(statistics.to)) : now;
  return Math.floor(through / fiveMinutes) * fiveMinutes;
};

/**
 * The line from the 5-minute roll-ups since `now` less a day, and what it
 * reads now, if anything: a run ends where a 5 minutes went unknown, as
 * while the sensor was offline.
 */
export function dayLine(
  statistics: DayStatistics | null,
  now: number,
  current: number | null,
  field: HistoryField = "value",
): DayLine {
  const from = now - dayMs;
  const periods = statisticsOf(statistics, field).filter(
    (each) => Date.parse(each.start) + fiveMinutes > from,
  );
  const runs: Point[][] = [];
  let run: Point[] = [];
  let last: number | null = null;
  for (const period of periods) {
    const start = Date.parse(period.start);
    if (last !== null && start - last > fiveMinutes) {
      runs.push(run);
      run = [];
    }
    run.push({
      at: Math.max(from, start + fiveMinutes / 2),
      value: period.mean,
    });
    last = start;
  }
  if (current !== null) {
    // What it reads now joins the line when the last 5 minutes it was
    // known were the latest ended; otherwise it starts a run of its own.
    if (last !== null && last + fiveMinutes < rolledThrough(statistics, now)) {
      runs.push(run);
      run = [];
    }
    run.push({ at: now, value: current });
  }
  if (run.length > 0) runs.push(run);
  const values = [
    ...periods.flatMap((each) => [each.min, each.max]),
    ...(current === null ? [] : [current]),
  ];
  return {
    runs,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
  };
}

/** The home's last 7 days, today last, from the hourly roll-ups and what it reads now. */
export function weekRanges(
  clock: HomeClock,
  statistics: Pick<DeviceStatistics, "fields"> | null,
  now: number,
  current: number | null,
  field: HistoryField = "value",
): WeekRange[] {
  const hours: HistoryStatistic[] = statisticsOf(statistics, field);
  const days: WeekRange[] = [];
  for (let back = 6; back >= 0; back--) {
    const start = clock.startOfDay(now, back);
    const end = clock.startOfDay(now, back - 1);
    // An hour that the home's midnight splits counts on the day it starts.
    const own = hours.filter((hour) => {
      const at = Date.parse(hour.start);
      return at >= start && at < end;
    });
    const values = own.flatMap((hour) => [hour.min, hour.max]);
    if (back === 0 && current !== null) values.push(current);
    days.push(
      values.length > 0
        ? { start, min: Math.min(...values), max: Math.max(...values) }
        : { start, min: null, max: null },
    );
  }
  return days;
}

/** The lowest and highest of the week, over the days that were known. */
export function weekRange(days: readonly WeekRange[]) {
  const known = days.filter((day) => day.min !== null);
  return known.length
    ? {
        min: Math.min(...known.map((day) => day.min)),
        max: Math.max(...known.map((day) => day.max)),
      }
    : null;
}

// The 5 minutes of a day's roll-ups that end after `now` less a day.
const dayOf = (
  statistics: Pick<DeviceStatistics, "fields"> | null,
  field: HistoryField,
  now: number,
) =>
  statisticsOf(statistics, field).filter(
    (each) => Date.parse(each.start) + fiveMinutes > now - dayMs,
  );

const liveFrom = (
  statistics: DayStatistics | null,
  now: number,
  latest: HistoryStatistic | undefined,
) =>
  Math.max(
    rolledThrough(statistics, now),
    latest ? Date.parse(latest.start) + fiveMinutes : -Infinity,
  );

const secondsHeated = (period: HistoryStatistic) =>
  period.mean * period.seconds;

/**
 * When a thermostat heated (or cooled) over the last 24 hours, from the
 * share of each 5 minutes it did: a run of such 5 minutes is one span,
 * which starts late in its first and ends early in its last by the share
 * it didn't, as a single start or stop in each does. A live span starts
 * after the last completed period the snapshot covers.
 */
export function heatingSpans(
  statistics: DayStatistics | null,
  now: number,
  heatingNow: boolean,
  field: "heating" | "cooling" = "heating",
): LineSpan[] {
  const periods = dayOf(statistics, field, now);
  const spans: LineSpan[] = [];
  for (const period of periods) {
    if (period.mean <= 0) continue;
    const start = Date.parse(period.start);
    const heated = secondsHeated(period) * 1_000;
    const last = spans.at(-1);
    // A span heated to the end of the 5 minutes before goes on from the
    // start of these; any other starts late in them.
    if (last && last.to === start) last.to = start + heated;
    else
      spans.push({
        from: start + fiveMinutes - heated,
        to: start + fiveMinutes,
      });
  }
  if (heatingNow) {
    const end = liveFrom(statistics, now, periods.at(-1));
    const last = spans.at(-1);
    if (last && last.to === end) last.to = now;
    else spans.push({ from: end, to: now });
  }
  const from = now - dayMs;
  return spans
    .map((span) => ({
      from: Math.max(from, span.from),
      to: Math.min(now, span.to),
    }))
    .filter((span) => span.to > span.from);
}

/** How long a thermostat heated (or cooled) over the last 24 hours, in seconds. */
export function heatedSeconds(
  statistics: Pick<DeviceStatistics, "fields"> | null,
  now: number,
  field: "heating" | "cooling" = "heating",
) {
  return Math.round(
    dayOf(statistics, field, now).reduce(
      (sum, period) => sum + secondsHeated(period),
      0,
    ),
  );
}

/**
 * The target a thermostat heated (or cooled) to while it used it over the
 * last 24 hours, as runs of values each held until the next, broken while
 * it was off, offline or in a mode that doesn't use it. A 5 minutes in
 * which the target changed ends at the next's, or at the target now; one
 * that uses it now holds its target to now.
 */
export function targetSteps(
  statistics: DayStatistics | null,
  now: number,
  targetNow: number | null,
  field: "heatTarget" | "coolTarget" = "heatTarget",
): Point[][] {
  const from = now - dayMs;
  const periods = dayOf(statistics, field, now);
  const tail = liveFrom(statistics, now, periods.at(-1));
  const runs: Point[][] = [];
  let run: Point[] = [];
  let joinedLive = false;
  periods.forEach((period, index) => {
    const start = Date.parse(period.start);
    const end = start + fiveMinutes;
    const next = periods[index + 1];
    const goesOn = next !== undefined && Date.parse(next.start) === end;
    const live = next === undefined && end === tail ? targetNow : null;
    const value =
      period.min === period.max
        ? period.min
        : goesOn
          ? next.min
          : (live ?? period.mean);
    if (run.at(-1)?.value !== value) {
      run.push({ at: Math.max(from, start), value });
    }
    if (!goesOn) {
      if (live !== null) {
        if (live !== value) run.push({ at: end, value: live });
        run.push({ at: now, value: live });
        joinedLive = true;
      } else run.push({ at: end, value });
      runs.push(run);
      run = [];
    }
  });
  if (!joinedLive && targetNow !== null) {
    runs.push([
      { at: tail, value: targetNow },
      { at: now, value: targetNow },
    ]);
  }
  return runs.filter((each) => each.length > 1);
}
