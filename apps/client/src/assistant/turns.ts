import {
  turnLimits,
  type ModelPlace,
  type RequestEnd,
  type RequestEvent,
  type RequestReply,
} from "@meetsanctum/app-sdk";

// The chat's exchanges, each a request and what came back for it, as the
// core's events say: the chat words and decides nothing of its own. A turn
// is sent, then taken with its request's id, then answered and ended. The
// events of a request can arrive before the core's answer to the send has
// given its id, so they wait (`early`) until a turn claims them.

export type Turn = {
  /** The chat's own key for it, from the moment it is sent. */
  key: number;
  text: string;
  /** When it was sent, in ms since the epoch. */
  at: number;
  /** The request's id, once the core has answered the send. */
  request?: string;
  /** The model the Assistant asked, such as Qwen3 8B. */
  model?: string;
  /** Whether its model was Local or Cloud, as it was sent or kept. */
  place?: ModelPlace;
  reply?: RequestReply;
  /** Why it ended, once it has. */
  ended?: RequestEnd;
  /** The send the core refused, or that didn't reach it, by its code. */
  notSent?: string;
  /** Stop was pressed before the core gave its id. */
  stopWanted?: boolean;
};

export type Turns = {
  turns: Turn[];
  /** The conversation's thread, once the core has given it. */
  thread?: string;
  /** Events of requests no turn has claimed yet, by request. */
  early: Map<string, RequestEvent[]>;
  next: number;
};

// How many requests' early events are kept: the core gives a send its id
// at once, so only those of a send under way are ever claimed.
const earlyKept = 8;

export const noTurns = (): Turns => ({ turns: [], early: new Map(), next: 1 });

/** Whether it still runs, as far as this screen knows. */
export const isRunning = (turn: Turn) =>
  turn.ended === undefined && turn.notSent === undefined;

/** Adds what was typed, as sent. */
export function sent(
  state: Turns,
  text: string,
  at: number,
  place?: ModelPlace,
): Turns {
  return {
    ...state,
    turns: [
      ...state.turns,
      { key: state.next, text, at, ...(place ? { place } : {}) },
    ],
    next: state.next + 1,
  };
}

/** The core took the send: its request's id, and its thread's. */
export function taken(
  state: Turns,
  key: number,
  request: string,
  thread: string,
): Turns {
  const events = state.early.get(request) ?? [];
  const early = new Map(state.early);
  early.delete(request);
  return {
    ...state,
    thread: state.thread ?? thread,
    early,
    turns: state.turns.map((turn) =>
      turn.key === key ? events.reduce(withEvent, { ...turn, request }) : turn,
    ),
  };
}

/** The send didn't get through, with the core's code or none. */
export function notSent(state: Turns, key: number, code: string): Turns {
  return {
    ...state,
    turns: state.turns.map((turn) =>
      turn.key === key ? { ...turn, notSent: code } : turn,
    ),
  };
}

/** Stop pressed: kept for a turn the core hasn't given its id yet. */
export function stopWanted(state: Turns, key: number): Turns {
  return {
    ...state,
    turns: state.turns.map((turn) =>
      turn.key === key ? { ...turn, stopWanted: true } : turn,
    ),
  };
}

/**
 * An event of a request: to its turn, or held until a send claims it. Other
 * threads' requests are none of this chat's, once it knows its own.
 */
export function heard(
  state: Turns,
  thread: string,
  request: string,
  event: RequestEvent,
): Turns {
  if (state.turns.some((turn) => turn.request === request)) {
    return {
      ...state,
      turns: state.turns.map((turn) =>
        turn.request === request ? withEvent(turn, event) : turn,
      ),
    };
  }
  if (state.thread !== undefined && thread !== state.thread) return state;
  // A conversation reopened while a request ran in it: that request is the
  // one its last turn waits for (threads.ts, keys below zero).
  const reopened = state.turns.find(
    (turn) => turn.key < 0 && turn.request === undefined && isRunning(turn),
  );
  if (reopened) {
    return {
      ...state,
      turns: state.turns.map((turn) =>
        turn === reopened ? withEvent({ ...turn, request }, event) : turn,
      ),
    };
  }
  if (
    !state.turns.some((turn) => turn.request === undefined && isRunning(turn))
  )
    return state;
  const early = new Map(state.early);
  early.set(request, [...(early.get(request) ?? []), event]);
  while (early.size > earlyKept) early.delete(early.keys().next().value!);
  return { ...state, early };
}

// Allow ten seconds beyond the request limit for its ended event to arrive,
// as when the connection dropped meanwhile.
export const givenUpAfterMs = turnLimits.turnMs + 10_000;

/** Ends what runs past its time by `now`. */
export function gaveUp(state: Turns, now: number): Turns {
  return {
    ...state,
    turns: state.turns.map((turn) =>
      isRunning(turn) && turn.at + givenUpAfterMs <= now
        ? { ...turn, ended: "timed_out" }
        : turn,
    ),
  };
}

function withEvent(turn: Turn, event: RequestEvent): Turn {
  switch (event.kind) {
    case "asking":
      return { ...turn, model: event.model };
    case "reply":
      return { ...turn, reply: event.reply };
    case "ended":
      return { ...turn, ended: event.why };
    default:
      return turn;
  }
}
