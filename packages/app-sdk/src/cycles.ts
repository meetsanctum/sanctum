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
