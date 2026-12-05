import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";

import { usePreview } from "./use-preview";
import { useThrottledSend } from "./use-throttled-send";

const clampLevel = (level: number) =>
  Math.max(0, Math.min(100, Math.round(level)));

/**
 * A level from 0 to 100 as a tall slider, filled from the bottom, such as a
 * light's brightness, as a thin bar filled from the start, such as a
 * player's volume under its buttons, or as a row filled from the start with
 * its words over the fill, such as each player's volume in a list of them.
 * It follows a drag at once and sends the level once the drag ends, so a
 * drag is one command; a tap sends where it lands, and keys step it at most
 * every 300 ms. What it was sent shows until the level it is given changes,
 * or a failure puts it back.
 */
export function LevelSlider(
  props: {
    /** What a screen reader calls it: "Office brightness". */
    label: string;
    level: number;
    /** What fills it up to its level. */
    fill: string;
    /** What a screen reader says of a level: "40%" or "Off". */
    valueText: (level: number) => string;
    disabled?: boolean;
    /** How many commands from it have failed here, so each shows. */
    failures?: number;
    onLevel: (level: number) => void;
    /**
     * What goes around the slider, given the level it shows now, a dragged
     * one included: a light's sun above it and its level below.
     */
    frame?: (slider: ReactNode, shown: number) => ReactNode;
  } & (
    | {
        /** A fully rounded row, 48 px tall and 56 px on a touch screen. */
        shape: "row";
        /** What a row shows over its fill, such as an icon and a name. */
        children?: ReactNode;
      }
    | {
        /** Tall (default), 96 by 288 px, or a 6 px bar with a 44 px target. */
        shape?: "tall" | "bar";
        children?: never;
      }
  ),
) {
  const disabled = props.disabled ?? false;
  const isBar = props.shape === "bar";
  const isRow = props.shape === "row";
  // A bar and a row fill from the start, a tall slider from the bottom.
  const isAcross = isBar || isRow;
  const preview = usePreview<number>(String(props.level), props.failures);
  // Where the drag started and last moved, so a row can tell a scroll the
  // browser took over from a drag a host reports as cancelled.
  const drag = useRef<{
    pointerId: number;
    value: number;
    from: { x: number; y: number };
    to: { x: number; y: number };
  } | null>(null);
  const [isDragging, setDragging] = useState(false);
  const keys = useThrottledSend(props.onLevel, !disabled);
  const shown = preview.value ?? props.level;

  useEffect(() => {
    if (!disabled) return;
    drag.current = null;
    setDragging(false);
    preview.clear();
  }, [disabled, preview.clear]);

  const at = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return clampLevel(
      isAcross
        ? ((event.clientX - box.left) / (box.width || 1)) * 100
        : (1 - (event.clientY - box.top) / (box.height || 1)) * 100,
    );
  };
  const end = (to: number) => {
    drag.current = null;
    setDragging(false);
    // A previous command may still be in flight even when this matches
    // the reported level, so the final choice must always go out.
    props.onLevel(to);
    preview.hold(to);
  };
  const endAtLastMove = (event: PointerEvent<HTMLDivElement>) => {
    // A release from the browser or its host may arrive before React renders
    // the last move. Use the value tracked by the drag itself.
    const active = drag.current;
    if (active?.pointerId === event.pointerId) end(active.value);
  };

  const fill = (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 transition-transform duration-150 group-data-dragging:transition-none motion-reduce:transition-none ${isAcross ? "origin-left" : "origin-bottom"}`}
      style={{
        background: props.fill,
        transform: `${isAcross ? "scaleX" : "scaleY"}(${shown / 100})`,
      }}
    />
  );
  const slider = (
    <div
      onPointerDown={(event) => {
        // The slider's drags are its own, never the pages' swipes.
        event.stopPropagation();
        if (
          disabled ||
          event.button !== 0 ||
          event.isPrimary === false ||
          drag.current !== null
        )
          return;
        keys.flush();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        const value = at(event);
        const from = { x: event.clientX, y: event.clientY };
        drag.current = { pointerId: event.pointerId, value, from, to: from };
        setDragging(true);
        preview.drag(value);
      }}
      onPointerMove={(event) => {
        const active = drag.current;
        if (active?.pointerId !== event.pointerId) return;
        active.value = at(event);
        active.to = { x: event.clientX, y: event.clientY };
        preview.drag(active.value);
      }}
      onPointerUp={(event) => {
        if (drag.current?.pointerId === event.pointerId) end(at(event));
      }}
      onPointerCancel={(event) => {
        // A row lets the browser take over a vertical touch to scroll its
        // list, which it cancels before or soon after the first move: unless
        // the touch had already moved across, more than up or down, the level
        // stays as it was. Any other cancel comes from around the page, such
        // as a host app that reports a lifted finger as cancelled, and the
        // drag ends where it was.
        const active = drag.current;
        const across = active && Math.abs(active.to.x - active.from.x);
        const upOrDown = active && Math.abs(active.to.y - active.from.y);
        if (
          isRow &&
          active?.pointerId === event.pointerId &&
          !(across! >= 4 && across! > upOrDown!)
        ) {
          drag.current = null;
          setDragging(false);
          preview.clear();
          return;
        }
        endAtLastMove(event);
      }}
      onLostPointerCapture={(event) => {
        if (event.target === event.currentTarget) endAtLastMove(event);
      }}
      data-dragging={isDragging ? "" : undefined}
      className={
        isBar
          ? `group relative flex h-11 w-full items-center ${disabled ? "pointer-events-none" : "[touch-action:none]"}`
          : isRow
            ? `group relative flex h-12 w-full items-center overflow-hidden rounded-full bg-white/10 pointer-coarse:h-14 has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50 ${disabled ? "pointer-events-none opacity-50" : "[touch-action:pan-y]"}`
            : "group relative h-72 w-24 overflow-hidden rounded-2xl bg-white/14 [touch-action:none] has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50"
      }
    >
      {isRow ? (
        <>
          {fill}
          <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-3 px-4">
            {props.children}
          </span>
        </>
      ) : isBar ? (
        <span
          aria-hidden="true"
          className="pointer-events-none relative h-1.5 w-full overflow-hidden rounded-full bg-white/22 group-has-[input:focus-visible]:ring-3 group-has-[input:focus-visible]:ring-ring/50"
        >
          {fill}
        </span>
      ) : (
        fill
      )}
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={shown}
        aria-label={props.label}
        aria-valuetext={props.valueText(shown)}
        disabled={disabled}
        onChange={(event) => {
          const level = Number(event.target.value);
          keys.send(level);
          preview.hold(level);
        }}
        onBlur={() => keys.flush()}
        className="sr-only"
      />
    </div>
  );
  return props.frame ? props.frame(slider, shown) : slider;
}
