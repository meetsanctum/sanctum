const minute = 60_000;
const windowMs = 60 * minute;
// How long a draw must hold, in whole minutes in a row, to be what it
// draws while idle: longer than a display waking or a valve opening
// before a programme starts.
const heldMinutes = 5;

/**
 * What a machine drew while idle over the last hour: the least it drew
 * through each whole minute it idled, and the idle draw it says now. A
 * reading holds until the next, or until it stops idling.
 */
export type IdleDraws = {
  minutes: { minute: number; low: number }[];
  now: { since: number; at: number; watts: number; low: number } | null;
};

export const noIdleDraws: IdleDraws = { minutes: [], now: null };

/**
 * The last hour's idle draw after a look at `at`: with what it draws now
 * while idle, or, without `watts`, with its idling ended. At most one entry
 * per minute, however often its driver reports.
 */
export function learnIdlePower(
  draws: IdleDraws,
  at: number,
  watts?: number,
): IdleDraws {
  const minutes = draws.minutes.filter(
    (each) => at - each.minute * minute < windowMs,
  );
  let now = draws.now;
  if (now) {
    const current = Math.floor(now.at / minute);
    const reached = Math.floor(at / minute);
    if (reached > current) {
      // The minute under way is whole once it idled from its start.
      if (now.since <= current * minute && at - current * minute < windowMs) {
        minutes.push({ minute: current, low: now.low });
      }
      const held = Math.max(current + 1, reached - windowMs / minute + 1);
      for (let each = held; each < reached; each++) {
        minutes.push({ minute: each, low: now.watts });
      }
      now = { ...now, low: now.watts };
    }
  }
  if (watts === undefined) return { minutes, now: null };
  return {
    minutes,
    now: now
      ? { since: now.since, at, watts, low: Math.min(now.low, watts) }
      : { since: at, at, watts, low: watts },
  };
}

/**
 * What it draws while idle: the most it held through five whole minutes in
 * a row over the last hour, so a moment's higher reading never counts.
 * None until it has idled that long.
 */
export function sustainedIdlePower(draws: IdleDraws): number | undefined {
  const { minutes } = draws;
  let sustained: number | undefined;
  for (let first = 0; first + heldMinutes <= minutes.length; first++) {
    const last = first + heldMinutes - 1;
    if (minutes[last]!.minute - minutes[first]!.minute !== heldMinutes - 1) {
      continue;
    }
    let low = Infinity;
    for (let each = first; each <= last; each++) {
      low = Math.min(low, minutes[each]!.low);
    }
    sustained = Math.max(sustained ?? low, low);
  }
  return sustained;
}
