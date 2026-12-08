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
// the day of the reading that shows it. A reading below the one before is
// a plug that counts again from zero, so it counts on from its value, as
// the core's roll-ups do.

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

/**
 * Each rise of the count after `from`, at the reading that shows it, from
 * the readings since the roll-ups, the first of them what it was at
 * `from`, and the readings seen live since, where those are newer.
 */
export function risesSince(
  states: Pick<DeviceHistory, "states">["states"],
  from: number,
  live: readonly EnergyReading[],
): { at: number; kWh: number }[] {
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
  const rises: { at: number; kWh: number }[] = [];
  for (const [index, reading] of readings.entries()) {
    const before = readings[index - 1];
    if (!before || reading.at < from) continue;
    rises.push({
      at: reading.at,
      kWh:
        reading.level >= before.level
          ? reading.level - before.level
          : reading.level,
    });
  }
  return rises;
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
