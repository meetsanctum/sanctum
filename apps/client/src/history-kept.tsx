import type { LiveFeed } from "@meetsanctum/ui-sdk";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

// Whether a device's history is kept, as its detail follows it: turning
// Keep history off deletes the history and turning it on starts it afresh.
// Its Settings says so as the core answers, and the core says so live, for
// a choice made on another client too. Every page of the detail that shows
// its history reads it again then, though the detail's pages stay mounted:
// once for each change of the choice, so the core's word on one made here
// reads nothing more. A change missed while the live connection was away
// shows at a page's next read, as when the window is shown again; the
// feed's refresh comes every 30 seconds, too often to read history on.

export type HistoryKeptChanges = {
  /** Counts the changes to the choice. */
  revision: number;
  /** The choice last heard, if any. */
  kept?: boolean;
  /** Starts a save, whose answer applies only until a live choice arrives. */
  saving: () => (kept: boolean) => boolean;
};

const HistoryKeptContext = createContext<HistoryKeptChanges>({
  revision: 0,
  saving: () => () => true,
});

export const HistoryKeptProvider = HistoryKeptContext.Provider;

type Heard = { device?: string; revision: number; kept?: boolean };

/** Follows the choice to keep a device's history, for its detail's pages. */
export function useFollowHistoryKept(
  live: LiveFeed,
  device: string | undefined,
): HistoryKeptChanges {
  const [state, setState] = useState<Heard>({ device, revision: 0 });
  const liveChoices = useRef(0);
  const heard = useCallback(
    (kept: boolean) =>
      setState((last) =>
        last.device !== device || last.kept === kept
          ? last
          : { device, revision: last.revision + 1, kept },
      ),
    [device],
  );
  const saving = useCallback(() => {
    const before = liveChoices.current;
    return (kept: boolean) => {
      if (liveChoices.current !== before) return false;
      heard(kept);
      return true;
    };
  }, [heard]);
  useEffect(() => {
    setState((last) =>
      last.device === device ? last : { device, revision: 0 },
    );
    if (device === undefined) return;
    return live.subscribe({
      message(message) {
        if (message.type === "history.kept" && message.device === device) {
          liveChoices.current++;
          heard(message.kept);
        }
      },
      refresh() {
        // A choice may have been missed. Forget it without rereading history.
        setState((last) =>
          last.device === device && last.kept !== undefined
            ? { device, revision: last.revision }
            : last,
        );
      },
    });
  }, [live, device, heard]);
  const current = state.device === device ? state : { revision: 0 };
  return useMemo(
    () => ({ revision: current.revision, kept: current.kept, saving }),
    [current.revision, current.kept, saving],
  );
}

/** The choice to keep the history of the device whose detail this is. */
export function useHistoryKept() {
  return useContext(HistoryKeptContext);
}
