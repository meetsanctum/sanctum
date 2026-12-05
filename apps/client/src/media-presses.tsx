import type { MediaCommand } from "@meetsanctum/app-sdk";
import { Button, useShowFailed } from "@meetsanctum/ui-sdk";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";

import type { Media } from "./media";

// Presses on a device's page, such as a media player's (media-detail.tsx)
// or a thermostat's (thermostat-detail.tsx), that didn't work.
// Each shows on the button pressed, as a tile's does: a red wash in its
// shape and a shake, never a message. A screen reader hears it, naming the
// device first and which way it didn't go. A press the device has meanwhile
// reported as done shows nothing. Each press is followed on its own, so a
// refused power on Remote never shakes a button on Playing.

/** Sends a command, and calls `onFailure` if it didn't work. */
export type SendCommand<Command = MediaCommand> = (
  command: Command,
  onFailure?: () => void,
) => void;

/**
 * The presses of a page's buttons that didn't work, counted per button, and
 * what a screen reader last heard. `press` sends a command that
 * shows on `which` if it fails, unless `done` says the player has reported
 * it done since.
 */
export function useFailedPresses<
  Which extends string,
  Part extends { observed: unknown } = Media,
  Command = MediaCommand,
>(capability: Part, onCommand: SendCommand<Command>) {
  const [failed, setFailed] = useState<{
    counts: Partial<Record<Which, number>>;
    said?: { count: number; words: string };
  }>({ counts: {} });
  // The report and announcement from the last render that reached the page.
  const latest = useRef(capability);
  const announcedThrough = useRef(0);
  useLayoutEffect(() => {
    latest.current = capability;
    announcedThrough.current = failed.said?.count ?? 0;
  }, [capability, failed.said]);
  const press = useCallback(
    (
      which: Which,
      command: Command,
      words: string,
      done?: (observed: Part["observed"]) => boolean,
    ) => {
      // A reversal can already match the report from before the first press.
      const matchedAtPress = done?.(latest.current.observed);
      onCommand(command, () => {
        if (!matchedAtPress && done?.(latest.current.observed)) return;
        const announced = announcedThrough.current;
        setFailed((before) => {
          const previous = before.said;
          return {
            counts: {
              ...before.counts,
              [which]: (before.counts[which] ?? 0) + 1,
            },
            // Refusals batched into one render share an alert so that the
            // second doesn't cut off the first.
            said: {
              count: (previous?.count ?? 0) + 1,
              words:
                previous && previous.count > announced
                  ? `${previous.words} ${words}`
                  : words,
            },
          };
        });
      });
    },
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
}: Omit<ComponentProps<typeof Button>, "asChild" | "className"> & {
  failures?: number;
}) {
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
