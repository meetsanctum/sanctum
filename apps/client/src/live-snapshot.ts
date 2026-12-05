import type { LiveMessage } from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useRef, useState } from "react";

// A live update supersedes any pending read. Reads also supersede each
// other, and stopping discards the answer from a read still in flight.
export function useLiveSnapshot<T>(
  live: LiveFeed,
  initial: T,
  readSnapshot: () => Promise<T>,
  fromMessage: (message: LiveMessage) => T | undefined,
) {
  const [value, setValue] = useState(() => initial);
  const revision = useRef(0);

  const stop = useCallback(() => {
    revision.current += 1;
  }, []);

  const read = useCallback(async () => {
    const id = ++revision.current;
    try {
      const snapshot = await readSnapshot();
      if (id === revision.current) setValue(() => snapshot);
    } catch {
      // The live feed or the next read brings the current value.
    }
  }, [readSnapshot]);

  useEffect(() => {
    const unsubscribe = live.subscribe({
      message(message) {
        const next = fromMessage(message);
        if (next === undefined) return;
        stop();
        setValue(() => next);
      },
    });
    return () => {
      unsubscribe();
      stop();
    };
  }, [live, fromMessage, stop]);

  return { value, read, stop };
}
