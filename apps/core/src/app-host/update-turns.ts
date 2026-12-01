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
  // This app needs to wait before it can ask again.
  | "defer"
  // It can't go on, or nobody needs it now: the next asks.
  | "left";

export function createUpdateTurns<T>(options: {
  settleMs: number;
  pauseMs: number;
  rank: (item: T) => number;
  same: (a: T, b: T) => boolean;
  ask: (key: string, item: T) => Promise<TurnAnswer>;
  onError: (key: string, error: unknown) => void;
  onOrderChanged?: () => void;
}) {
  type Waiting = { item: T; arrived: number; retryAt: number };
  const line = new Map<string, Waiting>();
  let arrivals = 0;
  // Whose turn it is, from its first ask until it began or left.
  let asking: string | undefined;
  // Only the current request can advance the line or schedule a retry.
  let inFlight: Waiting | undefined;
  let wake = false;
  let timer: NodeJS.Timeout | undefined;
  let isClosed = false;
  let settling = false;

  function later(work: () => void, ms: number) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      work();
    }, ms);
    timer.unref();
  }

  function ordered() {
    const now = Date.now();
    return [...line.entries()].sort(
      ([aKey, a], [bKey, b]) =>
        Number(bKey === asking) - Number(aKey === asking) ||
        Number(a.retryAt > now) - Number(b.retryAt > now) ||
        options.rank(a.item) - options.rank(b.item) ||
        a.arrived - b.arrived,
    );
  }

  function next() {
    if (isClosed || asking !== undefined) return;
    const [first] = ordered();
    if (!first) return;
    const now = Date.now();
    if (first[1].retryAt > now) {
      later(
        next,
        Math.min(...[...line.values()].map(({ retryAt }) => retryAt)) - now,
      );
      return;
    }
    asking = first[0];
    options.onOrderChanged?.();
    void ask(asking);
  }

  async function ask(key: string) {
    const waiting = line.get(key);
    if (isClosed || asking !== key || !waiting || inFlight === waiting) return;
    inFlight = waiting;
    wake = false;
    let answer: TurnAnswer;
    try {
      answer = await options.ask(key, waiting.item);
    } catch (error) {
      options.onError(key, error);
      answer = "waits";
    }
    if (isClosed || inFlight !== waiting) return;
    inFlight = undefined;
    if (answer === "waits") {
      later(() => void ask(key), wake ? 0 : options.pauseMs);
      return;
    }
    if (answer === "defer") {
      waiting.retryAt = Date.now() + options.pauseMs;
      asking = undefined;
      options.onOrderChanged?.();
      next();
    } else {
      leave(key);
    }
  }

  function leave(key: string) {
    line.delete(key);
    options.onOrderChanged?.();
    if (asking !== key) return;
    asking = undefined;
    inFlight = undefined;
    clearTimeout(timer);
    timer = undefined;
    next();
  }

  return {
    /** Joins the line, or takes its place again with a newer item. */
    join(key: string, item: T) {
      if (isClosed) return;
      if (asking === key && inFlight && options.same(inFlight.item, item)) {
        wake = true;
        return;
      }
      const earlier = line.get(key);
      line.set(key, {
        item,
        arrived: earlier?.arrived ?? arrivals++,
        retryAt: 0,
      });
      options.onOrderChanged?.();
      if (asking === key) {
        // A newer arrival asks at once, even past a request still under
        // way for the one before, which may never settle.
        if (inFlight) void ask(key);
        else later(() => void ask(key), 0);
      } else if (asking === undefined && !settling) {
        if (!timer && options.settleMs > 0) {
          settling = true;
          later(() => {
            settling = false;
            next();
          }, options.settleMs);
        } else {
          clearTimeout(timer);
          timer = undefined;
          next();
        }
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
      if (inFlight) wake = true;
      else later(() => void ask(key), 0);
    },

    order: () => ordered().map(([key]) => key),

    /** Whose turn it is, for tests and logs. */
    asking: () => asking,

    close() {
      isClosed = true;
      clearTimeout(timer);
      inFlight = undefined;
      line.clear();
    },
  };
}
