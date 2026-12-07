import { useLayoutEffect, useRef, type RefObject } from "react";

// A row that scrolls sideways follows a mouse that drags it, as it follows
// a finger: a mouse without a sideways wheel otherwise can't reach what is
// beyond its edge. A press that moves less than a few pixels is still a
// press, so its tile opens; one that moves further drags the row and
// presses nothing where it lets go. Touch and pens scroll the row natively,
// and a row that fits isn't dragged. It listens only while a press is
// under way past its first event, and does no work while the row is still.

/** How far a mouse moves before its press becomes a drag. */
const dragAfter = 4;

export function useDragScroll(ref: RefObject<HTMLElement | null>) {
  const followed = useRef<{ row: HTMLElement; stop: () => void } | null>(null);
  // A row can appear, go or be replaced as what it shows changes, so each
  // render checks it is still the one followed.
  useLayoutEffect(() => {
    const row = ref.current;
    if (followed.current?.row === row) return;
    followed.current?.stop();
    followed.current = row ? { row, stop: follow(row) } : null;
  });
  useLayoutEffect(
    () => () => {
      followed.current?.stop();
      followed.current = null;
    },
    [],
  );
}

function follow(row: HTMLElement) {
  let press: { id: number; x: number; left: number; moved: boolean } | null =
    null;
  // Whether the last press dragged, so the click it ends with presses nothing.
  let dragged = false;

  const down = (event: PointerEvent) => {
    dragged = false;
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    if (row.scrollWidth - row.clientWidth <= 1) return;
    press = {
      id: event.pointerId,
      x: event.clientX,
      left: row.scrollLeft,
      moved: false,
    };
    row.addEventListener("pointermove", move);
    row.addEventListener("pointerup", end);
    row.addEventListener("pointercancel", end);
    row.addEventListener("lostpointercapture", end);
  };
  const move = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.id) return;
    // Before the drag holds the mouse it can let go outside the row, which
    // then hears no pointerup: back over the row, it's only moving.
    if ((event.buttons & 1) === 0) return release();
    const across = event.clientX - press.x;
    if (!press.moved) {
      if (Math.abs(across) < dragAfter) return;
      press.moved = true;
      dragged = true;
      row.setPointerCapture?.(event.pointerId);
      // Text the press began to select stays unselected while it drags.
      window.getSelection()?.removeAllRanges();
      row.style.userSelect = "none";
      row.style.cursor = "grabbing";
    }
    row.scrollLeft = press.left - across;
  };
  const end = (event: PointerEvent) => {
    if (press && event.pointerId === press.id) release();
  };
  const release = () => {
    press = null;
    row.removeEventListener("pointermove", move);
    row.removeEventListener("pointerup", end);
    row.removeEventListener("pointercancel", end);
    row.removeEventListener("lostpointercapture", end);
    row.style.userSelect = "";
    row.style.cursor = "";
  };
  const click = (event: MouseEvent) => {
    // A drag that lets go over a tile does not press it; a keyboard's
    // click, with no pointer, always does.
    if (!dragged || event.detail === 0) return;
    dragged = false;
    event.stopPropagation();
    event.preventDefault();
  };

  row.addEventListener("pointerdown", down);
  row.addEventListener("click", click, true);
  return () => {
    row.removeEventListener("pointerdown", down);
    row.removeEventListener("click", click, true);
    if (press) release();
  };
}
