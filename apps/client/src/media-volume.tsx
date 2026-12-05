import { LevelSlider, useWords } from "@meetsanctum/ui-sdk";
import { Minus, Plus, Volume1, Volume2 } from "lucide-react";
import {
  useEffect,
  useRef,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import type { Media } from "./media";
import { FailingButton, type useFailedPresses } from "./media-presses";
import { mediaWords } from "./media-words";

// A media player's single volume on Playing, and the presses a volume
// takes, which the rows of players sharing a stream take too.

type VolumeStep = "up" | "down";
export type VolumePress = "volume" | VolumeStep;
export type VolumeFailures = Pick<
  ReturnType<typeof useFailedPresses<VolumePress>>,
  "counts" | "press"
>;

// The volume under the buttons, no wider than previous to next: a bar
// between a quiet and a loud speaker, which only mark its ends, or where
// the player only steps it, − Volume + held together in the middle. It is
// dimmed in its place while the player is off or offline, or where it has
// no volume to change, but not while it plays nothing.
export function Volume(props: {
  name: string;
  capability: Media;
  disabled: boolean;
  failed: VolumeFailures;
}) {
  const { words } = useWords(mediaWords);
  const { capability, failed } = props;
  const { volume } = capability.features;
  const disabled =
    props.disabled || capability.state?.on === false || volume === null;
  if (volume === "steps") {
    return (
      <div
        role="group"
        aria-label={words.volumeOf(props.name)}
        className="flex h-11 items-center justify-center gap-3.5"
      >
        <VolumeStepButtons
          name={props.name}
          disabled={disabled}
          failed={failed}
        >
          <span
            aria-hidden="true"
            className={`text-[15px] leading-5 text-white/64 ${disabled ? "opacity-50" : ""}`}
          >
            {words.volume}
          </span>
        </VolumeStepButtons>
      </div>
    );
  }
  // A bar moves from where the volume is, so it waits for the player to
  // say it: one that hasn't yet would start from nothing.
  const level = capability.state?.volume;
  const isBarDisabled = disabled || level === undefined;
  return (
    <div
      className={`grid grid-cols-[20px_minmax(0,1fr)_20px] items-center gap-2 text-white/50 ${isBarDisabled ? "opacity-50" : ""}`}
    >
      <Volume1 aria-hidden="true" className="size-5" />
      <LevelSlider
        shape="bar"
        label={words.volumeOf(props.name)}
        level={level ?? 0}
        fill="var(--white)"
        valueText={words.level}
        disabled={isBarDisabled}
        failures={failed.counts.volume}
        onLevel={(level) =>
          failed.press(
            "volume",
            { volume: level },
            words.volumeNotChanged(props.name),
            (observed) => observed?.volume === level,
          )
        }
      />
      <Volume2 aria-hidden="true" className="size-5" />
    </div>
  );
}

// A volume's − and +, with an optional label between them. Holding either
// repeats it.
export function VolumeStepButtons(props: {
  name: string;
  disabled: boolean;
  failed: VolumeFailures;
  children?: ReactNode;
}) {
  const { words } = useWords(mediaWords);
  const onStep = (volumeStep: VolumeStep) =>
    props.failed.press(
      volumeStep,
      { volumeStep },
      volumeStep === "up"
        ? words.volumeNotUp(props.name)
        : words.volumeNotDown(props.name),
    );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeated = useRef(false);
  const pointer = useRef<number | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pointer.current = null;
  };
  useEffect(() => stop, []);
  const holding = (step: VolumeStep) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      // A hold is the button's own, never the pages' swipe.
      event.stopPropagation();
      if (props.disabled || event.button !== 0 || event.isPrimary === false)
        return;
      if (pointer.current !== null) return;
      repeated.current = false;
      pointer.current = event.pointerId;
      const button = event.currentTarget;
      const again = (wait: number) => {
        timer.current = setTimeout(() => {
          if (
            button.disabled ||
            button.closest('[inert], [role="dialog"][data-state="closed"]')
          ) {
            stop();
            return;
          }
          repeated.current = true;
          onStep(step);
          again(300);
        }, wait);
      };
      again(400);
    },
    onPointerUp: endHold,
    onPointerLeave: endHold,
    onPointerCancel: endHold,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0 || !repeated.current) onStep(step);
    },
  });
  const endHold = (event: PointerEvent<HTMLButtonElement>) => {
    if (pointer.current === event.pointerId) stop();
  };
  return (
    <>
      <FailingButton
        variant="bare"
        size="playback-step"
        aria-label={words.volumeDown}
        disabled={props.disabled}
        failures={props.failed.counts.down}
        {...holding("down")}
      >
        <Minus aria-hidden="true" />
      </FailingButton>
      {props.children}
      <FailingButton
        variant="bare"
        size="playback-step"
        aria-label={words.volumeUp}
        disabled={props.disabled}
        failures={props.failed.counts.up}
        {...holding("up")}
      >
        <Plus aria-hidden="true" />
      </FailingButton>
    </>
  );
}
