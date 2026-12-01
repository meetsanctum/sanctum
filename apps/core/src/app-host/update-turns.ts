// The line apps' updates wait in for the manager's one slot. Only the first in
// line asks; the others wait without asking, so a host that updates every app
// at once hears one question at a time rather than one from each app. The
// lowest rank goes first, then the earliest to arrive; apps that arrive
// together, as after the core's own update, are sorted before the first
// asks, which waits `settleMs` for them.

/** What came of asking for the slot. */
export type TurnAnswer =
  // The manager took it: its turn is over and the next asks.
  | "began"
  // The slot is taken: it asks again after a pause, still first.
  | "waits"
  // It can't go on, or nobody needs it now: the next asks.
  | "left";

export function createUpdateTurns<T>(options: {
  settleMs: number;
  pauseMs: number;
  rank: (item: T) => number;
  ask: (key: string, item: T) => Promise<TurnAnswer>;
}) {
  const line = new Map<string, { item: T; arrived: number }>();
  let arrivals = 0;
  // Whose turn it is, from its first ask until it began or left.
  let asking: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  let isClosed = false;

  function later(work: () => void, ms: number) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      work();
    }, ms);
    timer.unref();
  }

  function next() {
    if (isClosed || asking !== undefined) return;
    const [first] = [...line.entries()].sort(
      ([, a], [, b]) =>
        options.rank(a.item) - options.rank(b.item) || a.arrived - b.arrived,
    );
    if (!first) return;
    asking = first[0];
    void ask(asking);
  }

  async function ask(key: string) {
    const waiting = line.get(key);
    if (isClosed || !waiting) return;
    let answer: TurnAnswer;
    try {
      answer = await options.ask(key, waiting.item);
    } catch {
      answer = "waits";
    }
    // A newer arrival of the same app asks in its place.
    if (isClosed || line.get(key) !== waiting) return;
    if (answer === "waits") {
      later(() => void ask(key), options.pauseMs);
      return;
    }
    leave(key);
  }

  function leave(key: string) {
    line.delete(key);
    if (asking !== key) return;
    asking = undefined;
    clearTimeout(timer);
    timer = undefined;
    next();
  }

  return {
    /** Joins the line, or takes its place again with a newer item. */
    join(key: string, item: T) {
      if (isClosed) return;
      const earlier = line.get(key);
      line.set(key, { item, arrived: earlier?.arrived ?? arrivals++ });
      if (asking === key) {
        later(() => void ask(key), 0);
      } else if (asking === undefined && !timer) {
        if (options.settleMs > 0) later(next, options.settleMs);
        else next();
      }
    },

    /** Leaves the line, as an app nobody updates any more. */
    leave,

    /** The slot is free again: the first in line asks now, not at its next try. */
    freed() {
      if (isClosed) return;
      if (asking === undefined) {
        if (!timer) next();
        return;
      }
      const key = asking;
      later(() => void ask(key), 0);
    },

    /** Whose turn it is, for tests and logs. */
    asking: () => asking,

    close() {
      isClosed = true;
      clearTimeout(timer);
      line.clear();
    },
  };
}
