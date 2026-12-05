import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useRef, useState } from "react";

import { CoreError, coreJson } from "../core-fetch";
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
// the core has given one, and what happens to it comes back over /api/live
// to every screen. Stop asks the core to end it. Each opening starts a new
// conversation; nothing is kept once it closes.

const acceptanceWaitMs = 5_000;

export function useChat(live: LiveFeed) {
  const [state, setState] = useState<Turns>(noTurns);
  const current = useRef(state);
  current.current = state;
  const nextKey = useRef(1);
  // Briefly wait for the preceding acceptance to give the thread, without
  // letting a stalled connection hold back a correction indefinitely.
  const accepted = useRef(Promise.resolve<string | undefined>(undefined));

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

  const stopRequest = useCallback((request: string) => {
    void coreJson("/api/assistant/stop", {
      method: "POST",
      json: { request },
    }).catch(() => undefined);
  }, []);

  const send = useCallback(
    (text: string) => {
      const key = nextKey.current++;
      setState((before) => sent(before, text, Date.now()));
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
              json: thread ? { text, thread } : { text },
            },
          );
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
    },
    [stopRequest],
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
    isRunning: running.length > 0,
    send,
    stop,
  };
}
