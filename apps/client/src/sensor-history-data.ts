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
// day adds when it heated, as spans behind the line, and the target it
// heated to while it was on, as a line held from each value to the next.

const fiveMinutes = 5 * 60_000;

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

/**
 * The line from the 5-minute roll-ups since `now` less a day, and what it
 * reads now, if anything: a run ends where a 5 minutes went unknown, as
 * while the sensor was offline.
 */
export function dayLine(
  statistics: Pick<DeviceStatistics, "fields" | "to"> | null,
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
    // Only a completed period covered by the snapshot can be missing.
    // Between refreshes, later periods have not been requested yet.
    const through = statistics ? Math.min(now, Date.parse(statistics.to)) : now;
    const currentPeriod = Math.floor(through / fiveMinutes) * fiveMinutes;
    if (last !== null && last + fiveMinutes < currentPeriod) {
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

/**
 * When a thermostat heated over the last 24 hours, from the share of each
 * 5 minutes it heated: a run of such 5 minutes is one span, which starts
 * late in its first and ends early in its last by the share it didn't
 * heat, as a single start or stop in each does. One that heats now runs on
 * to now.
 */
export function heatingSpans(
  statistics: Pick<DeviceStatistics, "fields"> | null,
  now: number,
  heatingNow: boolean,
): LineSpan[] {
  const periods = dayOf(statistics, "heating", now);
  const spans: LineSpan[] = [];
  for (const period of periods) {
    if (period.mean <= 0) continue;
    const start = Date.parse(period.start);
    const heated = period.mean * fiveMinutes;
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
    // Since the end of the last 5 minutes rolled up.
    const latest = periods.at(-1);
    const end = latest
      ? Date.parse(latest.start) + fiveMinutes
      : Math.floor(now / fiveMinutes) * fiveMinutes;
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

/** How long a thermostat heated over the last 24 hours, in seconds. */
export function heatedSeconds(
  statistics: Pick<DeviceStatistics, "fields"> | null,
  now: number,
) {
  return Math.round(
    dayOf(statistics, "heating", now).reduce(
      (sum, period) => sum + period.mean * period.seconds,
      0,
    ),
  );
}

/**
 * The target a thermostat heated to while it was on over the last 24
 * hours, as runs of values each held until the next, broken while it was
 * off or offline. A 5 minutes in which the target changed ends at the
 * next's, or at the target now; one that is on now holds its target to now.
 */
export function targetSteps(
  statistics: Pick<DeviceStatistics, "fields"> | null,
  now: number,
  targetNow: number | null,
): Point[][] {
  const from = now - dayMs;
  const periods = dayOf(statistics, "target", now);
  const runs: Point[][] = [];
  let run: Point[] = [];
  periods.forEach((period, index) => {
    const start = Date.parse(period.start);
    const next = periods[index + 1];
    const goesOn =
      next !== undefined && Date.parse(next.start) === start + fiveMinutes;
    const value =
      period.min === period.max
        ? period.min
        : goesOn
          ? next.min
          : (targetNow ?? period.mean);
    if (run.at(-1)?.value !== value) {
      run.push({ at: Math.max(from, start), value });
    }
    if (!goesOn) {
      const end = start + fiveMinutes;
      const last = index === periods.length - 1;
      if (last && targetNow !== null) {
        if (targetNow !== value) run.push({ at: end, value: targetNow });
        run.push({ at: now, value: targetNow });
      } else run.push({ at: end, value });
      runs.push(run);
      run = [];
    }
  });
  if (periods.length === 0 && targetNow !== null) {
    runs.push([
      { at: Math.floor(now / fiveMinutes) * fiveMinutes, value: targetNow },
      { at: now, value: targetNow },
    ]);
  }
  return runs.filter((each) => each.length > 1);
}
