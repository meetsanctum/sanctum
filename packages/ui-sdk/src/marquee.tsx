import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useReducedMotion } from "./reduce-motion";

// A line of text that scrolls where it is too long for its place, as a
// player's tile shows what plays: it rests at its reading start, then moves
// until a copy of it, a gap behind, has taken its place, and starts over.
// Only its transform moves, so the compositor draws it without the main
// thread. Where it stays still, it is cut with an ellipsis.

/** How fast it moves, in px a second. */
const speed = 30;
/** How long it rests at its start before each pass, in ms. */
const rest = 3_000;
/** The gap between the text and its copy, in px. */
const gap = 32;

export function Marquee({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const track = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  // The text's own width and the room it has, in px.
  const [size, setSize] = useState({ width: 0, room: 0 });
  const [inView, setInView] = useState(false);

  useLayoutEffect(() => {
    const outer = box.current;
    const inner = line.current;
    if (!outer || !inner) return;
    const measure = () =>
      setSize((was) => {
        const width = inner.offsetWidth;
        const room = outer.clientWidth;
        return was.width === width && was.room === room ? was : { width, room };
      });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // The tile's width changes with the grid, and the text's once the
    // font has loaded.
    const watch = new ResizeObserver(measure);
    watch.observe(outer);
    let gone = false;
    void document.fonts?.ready.then(() => {
      if (!gone) measure();
    });
    return () => {
      gone = true;
      watch.disconnect();
    };
  }, [text]);

  // A pixel to spare, as widths are rounded.
  const canMove =
    !reduced &&
    size.width > size.room + 1 &&
    typeof Element !== "undefined" &&
    typeof Element.prototype.animate === "function";

  useEffect(() => {
    const outer = box.current;
    if (!canMove || !outer || typeof IntersectionObserver === "undefined") {
      setInView(false);
      return;
    }
    const watch = new IntersectionObserver((entries) => {
      setInView(entries.at(-1)?.isIntersecting ?? false);
    });
    watch.observe(outer);
    return () => {
      watch.disconnect();
      watch.takeRecords();
    };
  }, [canMove]);

  const moves = canMove && inView;

  useEffect(() => {
    const outer = box.current;
    const moving = track.current;
    if (!moves || !outer || !moving) return;
    const shift = size.width + gap;
    const direction = getComputedStyle(outer).direction === "rtl" ? 1 : -1;
    const duration = rest + (shift / speed) * 1_000;
    const animation = moving.animate(
      [
        { transform: "translateX(0)" },
        { transform: "translateX(0)", offset: rest / duration },
        { transform: `translateX(${direction * shift}px)` },
      ],
      { duration, iterations: Infinity },
    );
    return () => animation.cancel();
  }, [moves, size.width, text]);

  return (
    <span
      ref={box}
      dir="auto"
      className={`block overflow-hidden text-start whitespace-nowrap ${moves ? "" : "text-ellipsis"} ${className}`}
    >
      <span
        ref={track}
        className={moves ? "inline-flex will-change-transform" : undefined}
      >
        <span ref={line}>{text}</span>
        {moves && (
          <span aria-hidden="true" style={{ marginInlineStart: gap }}>
            {text}
          </span>
        )}
      </span>
    </span>
  );
}
