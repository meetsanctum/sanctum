import type { ModelPlace, ModelSourceInfo } from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useRef, useState } from "react";

import { CoreError, coreJson } from "../core-fetch";
import { readThread, turnOf, turnsOf } from "./threads";
import {
  gaveUp,
  givenUpAfterMs,
  heard,
  isRunning,
  noTurns,
  notSent,
  sent,
  stopWanted,
  taken,
  type Turns,
} from "./turns";

// The chat's side of the core's contract with every front end: a typed
// request goes to /api/assistant/ask, in this conversation's thread once
// the core has given one, with the model source the conversation chose,
// and what happens to it comes back over /api/live to every screen. Stop
// asks the core to end it. A conversation starts anew, or opens one the
// Assistant kept where it left off, its earlier exchanges a page back at a
// time; one left is no longer followed here, though its request goes on.

const acceptanceWaitMs = 5_000;

export function useChat(
  live: LiveFeed,
  sources: readonly ModelSourceInfo[] | undefined,
) {
  const [state, setState] = useState<Turns>(noTurns);
  const current = useRef(state);
  current.current = state;
  const nextKey = useRef(1);
  // Briefly wait for the preceding acceptance to give the thread, without
  // letting a stalled connection hold back a correction indefinitely.
  const accepted = useRef(Promise.resolve<string | undefined>(undefined));
  // Which conversation is on show: a send or a read for one left behind
  // changes nothing here.
  const conversation = useRef(0);
  const opening = useRef(0);
  const pending = useRef(false);
  const [isOpening, setIsOpening] = useState(false);
  // The model source this conversation chose, by the core's id, else the
  // home's.
  const [source, setSource] = useState<string>();
  // Where its earlier exchanges go on from, while there are more.
  const [before, setBefore] = useState<number | null>(null);
  const readingEarlier = useRef(false);

  useEffect(
    () =>
      live.subscribe({
        message(message) {
          if (message.type !== "request") return;
          setState((before) =>
            heard(before, message.thread, message.request, message.event),
          );
        },
      }),
    [live],
  );

  /** Leaves the conversation on show for a new one. */
  const startNew = useCallback(() => {
    opening.current += 1;
    pending.current = false;
    setIsOpening(false);
    conversation.current += 1;
    accepted.current = Promise.resolve(undefined);
    // Its keys go on from the last conversation's, as sends count them.
    setState({ ...noTurns(), next: nextKey.current });
    setSource(undefined);
    setBefore(null);
  }, []);

  /** Opens a kept conversation where it left off; throws if it can't. */
  const open = useCallback(async (thread: string) => {
    const reading = ++opening.current;
    pending.current = true;
    setIsOpening(true);
    try {
      const read = await readThread(thread);
      if (reading !== opening.current) return;
      conversation.current += 1;
      accepted.current = Promise.resolve(thread);
      setState(turnsOf(read, nextKey.current));
      setSource(read.thread.source ?? undefined);
      setBefore(read.before);
    } finally {
      if (reading === opening.current) {
        pending.current = false;
        setIsOpening(false);
      }
    }
  }, []);

  /** Adds the page of exchanges before those on show. */
  const loadEarlier = useCallback(async () => {
    const thread = current.current.thread;
    if (!thread || before === null || readingEarlier.current) return;
    readingEarlier.current = true;
    const reading = conversation.current;
    try {
      const read = await readThread(thread, before);
      if (reading !== conversation.current) return;
      setState((shown) => ({
        ...shown,
        turns: [
          ...read.exchanges
            .filter(
              (exchange) =>
                !shown.turns.some((turn) => turn.key === -exchange.id),
            )
            .map((exchange) => turnOf(exchange, null)),
          ...shown.turns,
        ],
      }));
      setBefore(read.before);
    } finally {
      readingEarlier.current = false;
    }
  }, [before]);

  const stopRequest = useCallback((request: string) => {
    void coreJson("/api/assistant/stop", {
      method: "POST",
      json: { request },
    }).catch(() => undefined);
  }, []);

  const send = useCallback(
    (text: string, place?: ModelPlace) => {
      if (pending.current) return false;
      const key = nextKey.current++;
      const sending = conversation.current;
      const chosen =
        sources === undefined
          ? source
          : sources.find((each) => each.id === source)?.id;
      setState((before) => sent(before, text, Date.now(), place));
      const preceding = accepted.current;
      accepted.current = (async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const previousThread = await Promise.race([
          preceding,
          new Promise<undefined>((resolve) => {
            timer = setTimeout(() => resolve(undefined), acceptanceWaitMs);
          }),
        ]);
        clearTimeout(timer);
        if (sending !== conversation.current) return previousThread;
        const thread = current.current.thread ?? previousThread;
        const turn = current.current.turns.find((turn) => turn.key === key);
        if (
          turn &&
          (!isRunning(turn) || turn.at + givenUpAfterMs <= Date.now())
        ) {
          return thread;
        }
        try {
          const answer = await coreJson<{ request: string; thread: string }>(
            "/api/assistant/ask",
            {
              method: "POST",
              json: {
                text,
                ...(thread ? { thread } : {}),
                ...(chosen ? { source: chosen } : {}),
              },
            },
          );
          if (sending !== conversation.current) return answer.thread;
          setState((before) =>
            taken(before, key, answer.request, answer.thread),
          );
          // Stop came before the id it needs.
          if (
            current.current.turns.find((turn) => turn.key === key)?.stopWanted
          ) {
            stopRequest(answer.request);
          }
          return answer.thread;
        } catch (error: unknown) {
          if (sending !== conversation.current) return thread;
          setState((before) =>
            notSent(
              before,
              key,
              error instanceof CoreError ? error.code : "unreachable",
            ),
          );
          return thread;
        }
      })();
      return true;
    },
    [stopRequest, source, sources],
  );

  // Stops what runs: by its id, or as soon as the core gives it one.
  const stop = useCallback(() => {
    for (const turn of current.current.turns) {
      if (!isRunning(turn)) continue;
      if (turn.request) stopRequest(turn.request);
      else setState((before) => stopWanted(before, turn.key));
    }
  }, [stopRequest]);

  const running = state.turns.filter(isRunning);
  // The first of them to run out of time.
  const firstDue =
    running.length > 0
      ? Math.min(...running.map((turn) => turn.at)) + givenUpAfterMs
      : undefined;
  useEffect(() => {
    if (firstDue === undefined) return;
    const timer = setTimeout(
      () => setState((before) => gaveUp(before, Date.now())),
      Math.max(0, firstDue - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [firstDue]);

  return {
    turns: state.turns,
    thread: state.thread,
    isRunning: running.length > 0,
    isOpening,
    /** The model source this conversation chose, by its id, if it did. */
    source,
    setSource,
    hasEarlier: before !== null,
    loadEarlier,
    send,
    stop,
    startNew,
    open,
  };
}
