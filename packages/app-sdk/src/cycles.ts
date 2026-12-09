// A machine's cycle, as the core tells it from what its plug draws: a
// washing machine, a dryer or a dishwasher runs a programme, and the
// household wants to know that it runs and when it has finished, not how
// many watts it draws. Each type has its own rule (device-types.ts), so
// nobody has to set a threshold: running once it has drawn over a line for
// a while, finished once it has stayed under another for long enough to
// be past the pauses its programmes make.

/** When a machine of a type runs and when it has finished, by what it draws. */
export type CycleRule = {
  /** It runs once it has drawn over these watts... */
  startWatts: number;
  /** ...for this long. */
  startForMs: number;
  /** It has finished once it has stayed under these watts... */
  finishWatts: number;
  /** ...for this long, past the soaks and pauses mid-programme. */
  finishForMs: number;
};

/** How long a machine says it has finished before it says it isn't running. */
export const finishedForMs = 12 * 60 * 60_000;

/**
 * What a machine is doing, where it runs a programme and its plug measures:
 * running since it started, or finished since it ended. A machine that is
 * neither has none.
 */
export type DeviceCycle = {
  state: "running" | "finished";
  /** When it started running, or when it finished. */
  since: string;
};

/**
 * What the household may change of a machine's rule, where its own type's
 * doesn't fit it: the line it runs over, the line it finishes under and how
 * long it must stay under. How long it must draw over the first stays the
 * type's.
 */
export type CycleSettings = Pick<
  CycleRule,
  "startWatts" | "finishWatts" | "finishForMs"
>;

/**
 * A machine's Running and finished settings as it uses them, with those the
 * household set (`own`). Its finished line is its type's, or a little above
 * what it draws while idle, learnt from the last hour it was, where that is
 * higher, until the household sets one.
 */
export type DeviceCycleSettings = CycleSettings & {
  /** Its finished line is raised by its learnt idle draw. */
  learnt: boolean;
  own: Partial<CycleSettings>;
};

/** The watts a client offers for a machine's lines: 2 to 100 W. */
export const cycleWattChoices = [
  2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 30, 40, 50, 75, 100,
] as const;

/** The minutes a client offers for how long it stays under: 1 to 60. */
export const cycleMinuteChoices = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60] as const;

/** The range the core takes for a line, in watts, and for the wait, in minutes. */
export const cycleSettingsRange = {
  watts: { min: 2, max: 100 },
  minutes: { min: 1, max: 60 },
} as const;
