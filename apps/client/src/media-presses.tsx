import type { MediaCommand } from "@meetsanctum/app-sdk";
import { Button, useShowFailed } from "@meetsanctum/ui-sdk";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";

import type { Media } from "./media";

// Presses on a media player's pages (media-detail.tsx) that didn't work.
// Each shows on the button pressed, as a tile's does: a red wash in its
// shape and a shake, never a message. A screen reader hears it, naming the
// player first and which way it didn't go. A press the player has meanwhile
// reported as done shows nothing. Each press is followed on its own, so a
// refused power on Remote never shakes a button on Playing.

/** Sends a command, and calls `onFailure` if it didn't work. */
export type SendCommand = (
  command: MediaCommand,
  onFailure?: () => void,
) => void;

/**
 * The presses of a page's buttons that didn't work, counted per button, and
 * what a screen reader last heard of one. `press` sends a command that
 * shows on `which` if it fails, unless `done` says the player has reported
 * it done since.
 */
export function useFailedPresses<Which extends string>(
  capability: Media,
  onCommand: SendCommand,
) {
  const [failed, setFailed] = useState<{
    counts: Partial<Record<Which, number>>;
    said?: { count: number; words: string };
  }>({ counts: {} });
  // What the player last reported, for a failure that comes later.
  const latest = useRef(capability);
  useEffect(() => {
    latest.current = capability;
  }, [capability]);
  const press = useCallback(
    (
      which: Which,
      command: MediaCommand,
      words: string,
      done?: (observed: Media["observed"]) => boolean,
    ) =>
      onCommand(command, () => {
        if (done?.(latest.current.observed)) return;
        setFailed((before) => ({
          counts: {
            ...before.counts,
            [which]: (before.counts[which] ?? 0) + 1,
          },
          said: { count: (before.said?.count ?? 0) + 1, words },
        }));
      }),
    [onCommand],
  );
  return { counts: failed.counts, said: failed.said, press };
}

/** What a screen reader hears of a press that didn't work. */
export function FailedPressAnnouncement(props: {
  said?: { count: number; words: string };
}) {
  // Each failure is a new element, so the same words are said again.
  return (
    <span role="alert" className="sr-only">
      {props.said && <span key={props.said.count}>{props.said.words}</span>}
    </span>
  );
}

/** A button that shows each press of it that didn't work (`failures`). */
export function FailingButton({
  failures,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "className"> & { failures?: number }) {
  const { surface, wash } = useShowFailed(failures);
  return (
    <Button ref={surface} {...props} className="relative">
      <span
        ref={wash}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-(--danger) opacity-0"
      />
      <span className="relative grid place-items-center">{children}</span>
    </Button>
  );
}
