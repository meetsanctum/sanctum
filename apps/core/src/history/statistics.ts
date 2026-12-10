import type {
  Availability,
  CapabilityKind,
  HistoryField,
} from "@meetsanctum/app-sdk";

// History's roll-ups: each value of a capability over 5 minutes, and the
// hour from its twelve 5 minutes, as a mean with its least and greatest. A
// light reports only when it changes, so a value holds from one change to
// the next and the mean is weighed by how long it held. A counter, such as
// a power meter's energy, is rolled up as the rate it rose at instead
// (riseUps), so the same means, weighed by time, add up to what it counted.

/** A value from `at` until the next sample; null while it is not known. */
export type Sample = { at: number; value: number | null };

export type Rollup = {
  mean: number;
  min: number;
  max: number;
  // How long the value was known.
  seconds: number;
};

/** What a capability was: whether its device answered, and what it reported. */
export type Recorded = {
  availability: Availability;
  state: Record<string, unknown> | null;
};

// What each kind's values are in one recorded state: nothing is known of a
// device that does not answer, and a light's brightness counts only while
// it is on. A button has no state, so it records nothing; a sensor records
// its reading, a motion sensor whether it saw someone, a contact
// sensor whether it was open, and a media player whether it was playing
// and, where it has power, whether it was on. A thermostat records whether
// it was heating and cooling, where it can tell, and on, its heating target
// while in heat or auto, its cooling target while in cool or auto, and the
// temperature it went by, where it measures one. A power meter records
// what it draws and, where it counts, its energy. A smart speaker's
// microphones record nothing.
const values: {
  [K in CapabilityKind]:
    | ((recorded: Recorded) => Partial<Record<HistoryField, number | null>>)
    | null;
} = {
  light: ({ availability, state }) => {
    const on = known(availability, state) ? (state.on === true ? 1 : 0) : null;
    return {
      on,
      brightness:
        on === 1 && typeof state?.brightness === "number"
          ? state.brightness
          : null,
    };
  },
  switch: ({ availability, state }) => ({
    on: known(availability, state) ? (state.on === true ? 1 : 0) : null,
  }),
  button: null,
  sensor: ({ availability, state }) => ({
    value:
      known(availability, state) && typeof state.value === "number"
        ? state.value
        : null,
  }),
  motion: ({ availability, state }) => ({
    motion: known(availability, state) ? (state.motion === true ? 1 : 0) : null,
  }),
  contact: ({ availability, state }) => ({
    open: known(availability, state) ? (state.open === true ? 1 : 0) : null,
  }),
  media: ({ availability, state }) => ({
    playing: known(availability, state)
      ? state.activity === "playing"
        ? 1
        : 0
      : null,
    on:
      known(availability, state) && typeof state.on === "boolean"
        ? state.on
          ? 1
          : 0
        : null,
  }),
  audio: null,
  thermostat: ({ availability, state }) => {
    if (!known(availability, state)) {
      return {
        heating: null,
        cooling: null,
        on: null,
        heatTarget: null,
        coolTarget: null,
        temperature: null,
      };
    }
    const { mode, action } = state;
    const doing = (what: string) =>
      typeof action === "string" ? (action === what ? 1 : 0) : null;
    const target = (side: "heat" | "cool", value: unknown) =>
      (mode === side || mode === "auto") && typeof value === "number"
        ? value
        : null;
    return {
      heating: doing("heating"),
      cooling: doing("cooling"),
      on: typeof mode === "string" ? (mode === "off" ? 0 : 1) : null,
      heatTarget: target("heat", state.heatTarget),
      coolTarget: target("cool", state.coolTarget),
      temperature:
        typeof state.temperature === "number" ? state.temperature : null,
    };
  },
  power: ({ availability, state }) => {
    const isKnown = known(availability, state);
    return {
      power: isKnown && typeof state.power === "number" ? state.power : null,
      energy: isKnown && typeof state.energy === "number" ? state.energy : null,
    };
  },
};

// The fields that count, rising until a device is reset, by kind: a power
// meter's energy, in kWh.
const counters: Partial<Record<CapabilityKind, readonly HistoryField[]>> = {
  power: ["energy"],
};

/** Whether a kind's field counts on, so is rolled up as its rise (riseUps). */
export const isCounter = (kind: CapabilityKind, field: HistoryField) =>
  counters[kind]?.includes(field) ?? false;

function known(
  availability: Availability,
  state: Record<string, unknown> | null,
): state is Record<string, unknown> {
  return availability !== "offline" && state !== null;
}

/** Whether history records a capability of this kind. */
export const isRecorded = (kind: CapabilityKind) => values[kind] !== null;

/** Each value of a kind, field by field, over recorded states in order. */
export function samplesOf(
  kind: CapabilityKind,
  states: readonly (Recorded & { at: number })[],
): Map<HistoryField, Sample[]> {
  const fields = new Map<HistoryField, Sample[]>();
  const valuesOf = values[kind];
  if (!valuesOf) return fields;
  for (const recorded of states) {
    for (const [field, value] of Object.entries(valuesOf(recorded))) {
      const samples = fields.get(field as HistoryField) ?? [];
      samples.push({ at: recorded.at, value });
      fields.set(field as HistoryField, samples);
    }
  }
  return fields;
}

/**
 * The roll-up of each period of `periodMs` from `from` until `to`, by its
 * start, from samples in order. The first may be before `from`, carrying
 * the value in, and the last holds until `to`. A period in which the value
 * was never known has none.
 */
export function rollUps(
  samples: readonly Sample[],
  from: number,
  to: number,
  periodMs: number,
): Map<number, Rollup> {
  const sums = new Map<
    number,
    { weighted: number; ms: number; min: number; max: number }
  >();
  for (const [index, sample] of samples.entries()) {
    const value = sample.value;
    if (value === null) continue;
    let at = Math.max(sample.at, from);
    const until = Math.min(samples[index + 1]?.at ?? to, to);
    while (at < until) {
      const start = from + Math.floor((at - from) / periodMs) * periodMs;
      const end = Math.min(start + periodMs, until);
      const sum = sums.get(start) ?? {
        weighted: 0,
        ms: 0,
        min: value,
        max: value,
      };
      sum.weighted += value * (end - at);
      sum.ms += end - at;
      sum.min = Math.min(sum.min, value);
      sum.max = Math.max(sum.max, value);
      sums.set(start, sum);
      at = end;
    }
  }
  const rollups = new Map<number, Rollup>();
  for (const [start, sum] of sums) {
    rollups.set(start, {
      mean: sum.weighted / sum.ms,
      min: sum.min,
      max: sum.max,
      seconds: Math.round(sum.ms / 1000),
    });
  }
  return rollups;
}

// More than a home's whole supply draws, three phases of 100 A at 230 V
// being 69 kW: what a counter can have counted between two readings at
// most, so a reading that jumps further counts only that.
const mostKw = 100;

/**
 * What a counter counts on from: its level, read at `at`, and, after it
 * dropped to near zero, what it read before, while it is below that.
 */
type Count = { level: number; at: number; peak: number | null };

/**
 * What a counter rose by at a reading, and what it counts on from after.
 * A drop to below half of its level is a device that counts again from
 * zero, so it rose by the reading; a smaller step back is the count's
 * noise, which changes nothing. A count that comes back from near zero to
 * what it read before never started again, so it counts on from that. No
 * rise is more than the device can have drawn since the reading before.
 */
export function countOn(
  count: Count | null,
  value: number,
  at: number,
): { rise: number; count: Count } {
  if (count === null)
    return { rise: 0, count: { level: value, at, peak: null } };
  const { level, peak } = count;
  if (value < level && value >= level / 2) return { rise: 0, count };
  const most = (mostKw * Math.max(0, at - count.at)) / 3_600_000;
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

/**
 * A counter's roll-up of each period of `periodMs` from `from` until `to`,
 * by its start: how fast it rose while it was known, per hour, so its mean
 * times its hours is what it counted then, as kWh for a power meter's
 * energy. A rise belongs to the period of the reading that shows it, so
 * none is lost between periods rolled up apart, and is counted as countOn
 * says. Samples may begin before `from`, as what it counts on from.
 */
export function riseUps(
  samples: readonly Sample[],
  from: number,
  to: number,
  periodMs: number,
): Map<number, Rollup> {
  const rises = new Map<number, number>();
  let count: Count | null = null;
  for (const sample of samples) {
    if (sample.value === null) continue;
    const counted = countOn(count, sample.value, sample.at);
    if (count !== null && sample.at >= from && sample.at < to) {
      const start = from + Math.floor((sample.at - from) / periodMs) * periodMs;
      rises.set(start, (rises.get(start) ?? 0) + counted.rise);
    }
    count = counted.count;
  }
  const rollups = new Map<number, Rollup>();
  for (const [start, known] of rollUps(samples, from, to, periodMs)) {
    const rise = rises.get(start) ?? 0;
    // A reading in the period's last half second still counts.
    const seconds = Math.max(known.seconds, rise > 0 ? 1 : 0);
    if (seconds === 0) continue;
    const rate = (rise * 3600) / seconds;
    rollups.set(start, { mean: rate, min: rate, max: rate, seconds });
  }
  return rollups;
}

/** One roll-up of several, such as an hour's from its 5 minutes, weighed by how long each was known. */
export function combine(rollups: readonly Rollup[]): Rollup | null {
  const counted = rollups.filter((rollup) => rollup.seconds > 0);
  const seconds = counted.reduce((sum, rollup) => sum + rollup.seconds, 0);
  if (seconds === 0) return null;
  return {
    mean:
      counted.reduce((sum, rollup) => sum + rollup.mean * rollup.seconds, 0) /
      seconds,
    min: Math.min(...counted.map((rollup) => rollup.min)),
    max: Math.max(...counted.map((rollup) => rollup.max)),
    seconds,
  };
}
