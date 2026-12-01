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
  ask: (key: string, item: T) => Promise<TurnAnswer>;
  onError: (key: string, error: unknown) => void;
  onOrderChanged?: () => void;
}) {
  const line = new Map<string, { item: T; arrived: number; retryAt: number }>();
  let arrivals = 0;
  // Whose turn it is, from its first ask until it began or left.
  let asking: string | undefined;
  // Requests under way: one, but for a newer arrival of the same app, which
  // asks without waiting for its earlier request, whose answer is then ignored.
  let inFlight = 0;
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
    if (isClosed || inFlight > 0 || asking !== undefined) return;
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

  async function ask(key: string, isNewer = false) {
    const waiting = line.get(key);
    if (isClosed || !waiting || (inFlight > 0 && !isNewer)) return;
    inFlight += 1;
    wake = false;
    let answer: TurnAnswer;
    try {
      answer = await options.ask(key, waiting.item);
    } catch (error) {
      options.onError(key, error);
      answer = "waits";
    } finally {
      inFlight -= 1;
    }
    if (isClosed) return;
    const current = line.get(key);
    if (!current || asking !== key) return next();
    // A newer arrival takes its place once the old request has settled.
    if (current !== waiting || answer === "waits") {
      later(
        () => void ask(key),
        wake || current !== waiting ? 0 : options.pauseMs,
      );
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
    clearTimeout(timer);
    timer = undefined;
    next();
  }

  return {
    /** Joins the line, or takes its place again with a newer item. */
    join(key: string, item: T) {
      if (isClosed) return;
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
        if (inFlight > 0 && earlier && earlier.item !== item) {
          void ask(key, true);
        } else if (inFlight > 0) wake = true;
        else later(() => void ask(key), 0);
      } else if (asking === undefined && inFlight === 0 && !settling) {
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
      if (inFlight > 0) wake = true;
      else later(() => void ask(key), 0);
    },

    order: () => ordered().map(([key]) => key),

    /** Whose turn it is, for tests and logs. */
    asking: () => asking,

    close() {
      isClosed = true;
      clearTimeout(timer);
      line.clear();
    },
  };
}
