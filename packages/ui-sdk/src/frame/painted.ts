// When a page in its frame has painted, for it to say it's ready: the shell
// shows the frame from then, so it never shows one still empty. The first
// animation frame lays the page out, which starts its fonts loading, since
// a font loads only once text asks for it. Once the fonts are in, it waits
// two more animation frames, since a frame's callbacks run before its
// paint: by the second, the page has painted with them. A frame that gets
// no animation frames, as one in a hidden window, or one a web view doesn't
// draw while it's hidden (a device page's is 0 px tall until it's ready),
// still says it's ready after `capMs`, rather than being taken for a page
// that didn't open.

export const paintedWithinMs = 250;

/** Calls `done` once, when the page has painted or after `capMs`; returns a cancel. */
export function whenPainted(done: () => void, capMs = paintedWithinMs) {
  let isOver = false;
  let frame: number | undefined;
  const finish = () => {
    if (isOver) return;
    cancel();
    done();
  };
  const cap = setTimeout(finish, capMs);
  frame = requestAnimationFrame(() => {
    frame = undefined;
    // Lay the page out now, so the fonts it uses have begun to load.
    void document.body?.offsetHeight;
    // A web view without font loading's API has drawn what it has.
    const fonts: FontFaceSet | undefined = document.fonts;
    if (!fonts) {
      frame = requestAnimationFrame(finish);
      return;
    }
    void fonts.ready.then(() => {
      if (isOver) return;
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(finish);
      });
    });
  });
  function cancel() {
    isOver = true;
    clearTimeout(cap);
    if (frame !== undefined) cancelAnimationFrame(frame);
  }
  return cancel;
}
