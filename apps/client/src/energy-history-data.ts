import type {
  DeviceHistory,
  DeviceStatistics,
  HistoryState,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";

import { hourMs } from "./device-history-data";

// What a plug that counts its energy used each day of the home's last 7,
// from core History: the hourly roll-ups of how fast its count rose, and,
// for the time since the last of them, its readings, each rise counted on
// the day of the reading that shows it, as the core's roll-ups count it
// (countOn).

/** A day's kWh, from the start of its day on the home clock: null where nothing was known of it. */
export type EnergyDay = { start: number; value: number | null };

export type EnergyReading = { energy: number; at: number };

/** The latest end of the hours rolled up, or null where none is. */
export function rolledUpTo(statistics: Pick<DeviceStatistics, "fields">) {
  const hours = statistics.fields.energy ?? [];
  return hours.length === 0
    ? null
    : Math.max(...hours.map((hour) => Date.parse(hour.start) + hourMs));
}

const levelOf = (state: Omit<HistoryState, "at">) =>
  state.availability !== "offline" && typeof state.state?.energy === "number"
    ? state.state.energy
    : null;

// More than a home's whole supply draws, three phases of 100 A at 230 V
// being 69 kW: what a count can have risen by between two readings at most.
const mostKw = 100;

type Count = { level: number; at: number; peak: number | null };

/**
 * What a plug's count rose by at a reading, and what it counts on from
 * after, as the core's roll-ups count it. A drop to below half of its level
 * is a plug that counts again from zero, so it rose by the reading; a
 * smaller step back is the count's noise, which changes nothing. A count
 * that comes back from near zero to what it read before never started
 * again, so it counts on from that. No rise is more than the plug can have
 * drawn since the reading before.
 */
function countOn(
  count: Count | null,
  value: number,
  at: number,
): { rise: number; count: Count } {
  if (count === null)
    return { rise: 0, count: { level: value, at, peak: null } };
  const { level, peak } = count;
  if (value < level && value >= level / 2) return { rise: 0, count };
  const most = (mostKw * Math.max(0, at - count.at)) / hourMs;
  if (value < level) {
    return {
      rise: Math.min(value, most),
      count: { level: value, at, peak: peak ?? level },
    };
  }
  const back = peak !== null && value >= peak;
  return {
    rise: Math.min(value - (back ? peak : level), most),
    count: { level: value, at, peak: back ? null : peak },
  };
}

function readingsSince(
  states: Pick<DeviceHistory, "states">["states"],
  live: readonly EnergyReading[],
) {
  const readings = states.flatMap((state) => {
    const level = levelOf(state);
    return level === null ? [] : [{ at: Date.parse(state.at), level }];
  });
  const last = readings.at(-1);
  for (const reading of live) {
    if (
      (!last || reading.at > last.at) &&
      reading.energy !== readings.at(-1)?.level
    ) {
      readings.push({ at: reading.at, level: reading.energy });
    }
  }
  return readings;
}

/** Each rise after `from`, from fetched readings and the newer live ones. */
export function risesSince(
  states: Pick<DeviceHistory, "states">["states"],
  from: number,
  live: readonly EnergyReading[],
): { at: number; kWh: number }[] {
  const readings = readingsSince(states, live);
  const rises: { at: number; kWh: number }[] = [];
  let count: Count | null = null;
  for (const reading of readings) {
    const counted = countOn(count, reading.level, reading.at);
    if (count && reading.at >= from) {
      rises.push({ at: reading.at, kWh: counted.rise });
    }
    count = counted.count;
  }
  return rises;
}

/**
 * The live readings with one more, dropping the previous one in a minute
 * only when both its rise and the counter state survive. Resets, recovery,
 * noise and capped rises can need intermediate readings too.
 */
export function withReading(
  readings: readonly EnergyReading[],
  reading: EnergyReading,
  states: Pick<DeviceHistory, "states">["states"] | null = [],
): EnergyReading[] {
  const minute = (at: number) => Math.floor(at / 60_000);
  const before = readings.at(-2);
  if (
    states !== null &&
    before &&
    minute(before.at) === minute(reading.at) &&
    (states.length === 0 || before.at > Date.parse(states.at(-1)!.at))
  ) {
    let count: Count | null = null;
    for (const kept of readingsSince(states, readings.slice(0, -1))) {
      count = countOn(count, kept.level, kept.at).count;
    }
    const last = readings.at(-1)!;
    const previous = countOn(count, last.energy, last.at);
    const full = countOn(previous.count, reading.energy, reading.at);
    const compact = countOn(count, reading.energy, reading.at);
    if (
      Math.abs(previous.rise + full.rise - compact.rise) < 1e-12 &&
      full.count.level === compact.count.level &&
      full.count.at === compact.count.at &&
      full.count.peak === compact.count.peak
    ) {
      return [...readings.slice(0, -1), reading];
    }
  }
  return [...readings, reading];
}

/**
 * The home's last 7 days, today last: what each used, from the hourly
 * roll-ups, an hour that the home's midnight splits counting on either
 * side for its share, and the rises since the last of them.
 */
export function energyDays(
  clock: HomeClock,
  statistics: Pick<DeviceStatistics, "fields">,
  rises: readonly { at: number; kWh: number }[],
  /** Whether its count is known since the roll-ups, so today is too. */
  knownSince: number | null,
  now: number,
): EnergyDay[] {
  const hours = statistics.fields.energy ?? [];
  const days: EnergyDay[] = [];
  for (let back = 6; back >= 0; back--) {
    const start = clock.startOfDay(now, back);
    const end = clock.startOfDay(now, back - 1);
    let used = 0;
    let known = knownSince !== null && knownSince < end;
    for (const hour of hours) {
      const at = Date.parse(hour.start);
      const share =
        Math.max(0, Math.min(at + hourMs, end) - Math.max(at, start)) / hourMs;
      if (share === 0 || hour.seconds === 0) continue;
      known = true;
      used += ((hour.mean * hour.seconds) / 3600) * share;
    }
    for (const rise of rises) {
      if (rise.at >= start && rise.at < end) used += rise.kWh;
    }
    days.push({ start, value: known ? used : null });
  }
  return days;
}
