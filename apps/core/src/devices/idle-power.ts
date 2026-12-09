type IdleReading = { at: number; watts: number };

const minute = 60_000;
const windowMs = 60 * minute;

/** The last hour's idle draw, bounded to one maximum per minute. */
export function learnIdlePower(
  samples: readonly IdleReading[],
  at: number,
  watts?: number,
): IdleReading[] {
  const kept = samples.filter((each) => at - each.at < windowMs);
  if (watts === undefined) return kept;
  const bucket = kept.at(-1);
  if (bucket && Math.floor(bucket.at / minute) === Math.floor(at / minute)) {
    // Keep the maximum's own time so an older high reading expires.
    if (watts >= bucket.watts) kept[kept.length - 1] = { at, watts };
  } else {
    kept.push({ at, watts });
  }
  return kept;
}
